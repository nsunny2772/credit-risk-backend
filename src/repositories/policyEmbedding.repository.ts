import { createHash } from "node:crypto";

import { v5 as uuid } from "uuid";

import {
  EMBEDDING_ERRORS,
  EmbeddingStatus,
} from "@constants/policy-embedding.constants";
import { ChunkRunStatus } from "@constants/chunking.constants";
import { PolicyChunkAcceptanceEntity } from "@src/entities/policyChunkAcceptance.entity";
import { PolicyChunkRunEntity } from "@src/entities/policyChunkRun.entity";
import { PolicyDocumentChunkEntity } from "@src/entities/policyDocumentChunk.entity";
import { PolicyEmbeddingRunEntity } from "@src/entities/policyEmbeddingRun.entity";
import { PolicyVectorEntity } from "@src/entities/policyVector.entity";
import { recordAuditEvent } from "@repositories/audit.repository";
import createTenantService from "@services/tenant.service";
import type { DocumentSelection } from "@models/document.model";
import type {
  EmbeddingRepository,
  EmbeddingRepositoryDependencies,
  AcceptChunksInput,
  PrepareEmbeddingsInput,
  EmbeddingMutation,
  CurrentAcceptanceInput,
  EmbeddingLoadInput,
  EmbeddingAttempt,
  PersistEmbeddingBatchInput,
} from "@src/types/policy-embedding.types";
import { requireEntityManager } from "@utils/entity-manager";
import { throwError } from "@utils/throw-error";

const { INELIGIBLE, STALE, INVALID, NOT_FOUND } = EMBEDDING_ERRORS;
const createPolicyEmbeddingRepository = ({
  database,
}: EmbeddingRepositoryDependencies): EmbeddingRepository => {
  const tenants = createTenantService(database);
  const current = async ({
    manager,
    organizationId,
    documentId,
  }: CurrentAcceptanceInput) => {
    const result = await manager
      .getRepository(PolicyChunkAcceptanceEntity)
      .createQueryBuilder("acceptance")
      .innerJoin(
        PolicyChunkRunEntity,
        "source",
        "source.organization_id=acceptance.organization_id AND source.id=acceptance.chunk_run_id",
      )
      .where(
        "acceptance.organization_id=:organizationId AND source.document_id=:documentId",
        { organizationId, documentId },
      )
      .orderBy("acceptance.created_at", "DESC")
      .addOrderBy("acceptance.id", "DESC")
      .getOne();
    return result;
  };
  const accept = async ({
    identity,
    organizationId,
    id,
    chunkRunId,
    reason,
  }: AcceptChunksInput) => {
    const result = await tenants.authorized({
      identity,
      organizationId,
      allowed: ["owner", "admin"],
      run: async (db, actor) => {
        const manager = requireEntityManager(db);
        const chunkRun = await manager
          .getRepository(PolicyChunkRunEntity)
          .findOne({
            where: {
              organizationId,
              id: chunkRunId,
              documentId: id,
              status: ChunkRunStatus.CHUNKED,
            },
            lock: { mode: "pessimistic_write" },
          });
        if (!chunkRun) {
          const { code, message } = INELIGIBLE;
          throwError(422, code, message);
        }
        const repository = manager.getRepository(PolicyChunkAcceptanceEntity);
        const acceptanceId = uuid(`accept:${chunkRun.id}`, organizationId);
        const existing = await repository.findOneBy({
          organizationId,
          id: acceptanceId,
        });
        if (existing)
          return { id: existing.id, chunkRunId: existing.chunkRunId };
        await repository.insert({
          organizationId,
          id: acceptanceId,
          chunkRunId,
          actorSubject: identity.subject,
          reason,
        });
        await recordAuditEvent({
          db,
          actor,
          action: "policy_chunks.accepted",
          resourceId: chunkRunId,
          details: {
            documentId: id,
            chunkingVersion: chunkRun.chunkingVersion,
          },
        });
        return { id: acceptanceId, chunkRunId };
      },
    });
    return result;
  };
  const prepare = async ({
    identity,
    organizationId,
    id,
    chunkRunId,
    profile,
  }: PrepareEmbeddingsInput) => {
    const result = await tenants.authorized({
      identity,
      organizationId,
      allowed: ["owner", "admin"],
      run: async (db, actor) => {
        const manager = requireEntityManager(db);
        const acceptance = await current({
          manager,
          organizationId,
          documentId: id,
        });
        const source = await manager
          .getRepository(PolicyChunkRunEntity)
          .findOneBy({
            organizationId,
            id: chunkRunId,
            documentId: id,
            status: ChunkRunStatus.CHUNKED,
          });
        if (!source || acceptance?.chunkRunId !== chunkRunId) {
          const { code, message } = INELIGIBLE;
          throwError(422, code, message);
        }
        const runId = uuid(`embed:${chunkRunId}:${profile.id}`, organizationId);
        const runs = manager.getRepository(PolicyEmbeddingRunEntity);
        const existing = await runs.findOneBy({ organizationId, id: runId });
        if (!existing) {
          await runs.insert({
            organizationId,
            id: runId,
            chunkRunId,
            acceptanceId: acceptance.id,
            profile: profile.id,
            provider: profile.provider,
            model: profile.model,
            modelVersion: profile.modelVersion,
            dimensions: profile.dimensions,
          });
          await recordAuditEvent({
            db,
            actor,
            action: "policy_embeddings.requested",
            resourceId: runId,
            details: { documentId: id, chunkRunId, profile: profile.id },
          });
        }
        return { tenantId: organizationId, runId };
      },
    });
    return result;
  };
  const mutate = async <T>({ payload, run }: EmbeddingMutation<T>) => {
    const result = await tenants.session({
      identity: { subject: "background-worker" },
      organizationId: payload.tenantId,
      run: async (db) => {
        const value = await run(requireEntityManager(db));
        return value;
      },
    });
    return result;
  };
  const load = async ({ manager, payload, token }: EmbeddingLoadInput) => {
    const run = await manager.getRepository(PolicyEmbeddingRunEntity).findOne({
      where: { organizationId: payload.tenantId, id: payload.runId },
      lock: { mode: "pessimistic_write" },
    });
    if (
      !run ||
      run.attemptToken !== token ||
      run.status !== EmbeddingStatus.EMBEDDING
    ) {
      const { code, message } = STALE;
      throwError(409, code, message);
    }
    return run;
  };
  const begin = async ({ payload, token }: EmbeddingAttempt) => {
    const result = await mutate({
      payload,
      run: async (manager) => {
        const repository = manager.getRepository(PolicyEmbeddingRunEntity);
        const run = await repository.findOne({
          where: { organizationId: payload.tenantId, id: payload.runId },
          lock: { mode: "pessimistic_write" },
        });
        if (!run) {
          const { code, message } = NOT_FOUND;
          throwError(422, code, message);
        }
        if (run.status === EmbeddingStatus.EMBEDDED) return null;
        const source = await manager
          .getRepository(PolicyChunkRunEntity)
          .findOneBy({
            organizationId: payload.tenantId,
            id: run.chunkRunId,
            status: ChunkRunStatus.CHUNKED,
          });
        if (!source) {
          const { code, message } = INELIGIBLE;
          throwError(422, code, message);
        }
        const acceptance = await current({
          manager,
          organizationId: payload.tenantId,
          documentId: source.documentId,
        });
        if (acceptance?.id !== run.acceptanceId) {
          const { code, message } = INELIGIBLE;
          throwError(422, code, message);
        }
        await repository.update(
          { organizationId: payload.tenantId, id: run.id },
          {
            status: EmbeddingStatus.EMBEDDING,
            attemptToken: token,
            errorCode: null,
            updatedAt: new Date(),
          },
        );
        const chunkCount = await manager
          .getRepository(PolicyDocumentChunkEntity)
          .countBy({
            organizationId: run.organizationId,
            runId: run.chunkRunId,
          });
        return { ...run, chunkCount };
      },
    });
    return result;
  };
  const pending: EmbeddingRepository["pending"] = async (input) => {
    const result = await mutate({
      payload: input.payload,
      run: async (manager) => {
        const run = await load({ ...input, manager });
        const chunks = await manager
          .getRepository(PolicyDocumentChunkEntity)
          .createQueryBuilder("chunk")
          .leftJoin(
            PolicyVectorEntity,
            "vector",
            "vector.organization_id=chunk.organization_id AND vector.chunk_id=chunk.id AND vector.embedding_run_id=:runId",
            { runId: run.id },
          )
          .where(
            "chunk.organization_id=:organizationId AND chunk.run_id=:chunkRunId AND vector.id IS NULL",
            {
              organizationId: input.payload.tenantId,
              chunkRunId: run.chunkRunId,
            },
          )
          .orderBy("chunk.chunk_index", "ASC")
          .take(input.limit)
          .getMany();
        return chunks;
      },
    });
    return result;
  };
  const persist = async (input: PersistEmbeddingBatchInput) => {
    await mutate({
      payload: input.payload,
      run: async (manager) => {
        const run = await load({ ...input, manager });
        if (
          input.chunks.length !== input.vectors.length ||
          !input.chunks.length ||
          input.chunks.some(
            (chunk, index) =>
              chunk.organizationId !== run.organizationId ||
              chunk.runId !== run.chunkRunId ||
              input.vectors[index]?.length !== run.dimensions,
          )
        ) {
          const { code, message } = INVALID;
          throwError(422, code, message);
        }
        await manager
          .getRepository(PolicyVectorEntity)
          .createQueryBuilder()
          .insert()
          .values(
            input.chunks.map((chunk, index) => ({
              organizationId: run.organizationId,
              id: uuid(`${run.id}:${chunk.id}`, run.organizationId),
              embeddingRunId: run.id,
              chunkRunId: run.chunkRunId,
              chunkId: chunk.id,
              dimensions: run.dimensions,
              embedding: input.vectors[index],
              inputSha256: createHash("sha256")
                .update(chunk.searchText)
                .digest("hex"),
            })),
          )
          .orIgnore()
          .execute();
      },
    });
  };
  const finish = async (input: EmbeddingAttempt) => {
    const result = await mutate({
      payload: input.payload,
      run: async (manager) => {
        const run = await load({ ...input, manager });
        const total = await manager
          .getRepository(PolicyDocumentChunkEntity)
          .countBy({
            organizationId: run.organizationId,
            runId: run.chunkRunId,
          });
        const indexed = await manager
          .getRepository(PolicyVectorEntity)
          .countBy({
            organizationId: run.organizationId,
            embeddingRunId: run.id,
          });
        if (!total || indexed !== total) return false;
        await manager.getRepository(PolicyEmbeddingRunEntity).update(
          { organizationId: run.organizationId, id: run.id },
          {
            status: EmbeddingStatus.EMBEDDED,
            errorCode: null,
            updatedAt: new Date(),
          },
        );
        return true;
      },
    });
    return result;
  };
  const fail: EmbeddingRepository["fail"] = async (input) => {
    await mutate({
      payload: input.payload,
      run: async (manager) => {
        await manager.getRepository(PolicyEmbeddingRunEntity).update(
          {
            organizationId: input.payload.tenantId,
            id: input.payload.runId,
            attemptToken: input.token,
            status: EmbeddingStatus.EMBEDDING,
          },
          {
            status: input.terminal
              ? EmbeddingStatus.FAILED
              : EmbeddingStatus.PENDING,
            errorCode: input.code,
            updatedAt: new Date(),
          },
        );
      },
    });
  };
  const terminal: EmbeddingRepository["terminal"] = async (payload) => {
    await mutate({
      payload,
      run: async (manager) => {
        const repository = manager.getRepository(PolicyEmbeddingRunEntity);
        const run = await repository.findOne({
          where: { organizationId: payload.tenantId, id: payload.runId },
          lock: { mode: "pessimistic_write" },
        });
        if (run && run.status !== EmbeddingStatus.EMBEDDED)
          await repository.update(
            { organizationId: run.organizationId, id: run.id },
            {
              status: EmbeddingStatus.FAILED,
              errorCode: EMBEDDING_ERRORS.UNAVAILABLE.code,
              updatedAt: new Date(),
            },
          );
      },
    });
  };
  const inspect = async ({
    identity,
    organizationId,
    id,
  }: DocumentSelection) => {
    const result = await tenants.authorized({
      identity,
      organizationId,
      allowed: ["owner", "admin", "analyst", "reviewer"],
      run: async (db) => {
        const manager = requireEntityManager(db);
        const runs = await manager
          .getRepository(PolicyEmbeddingRunEntity)
          .createQueryBuilder("embedding")
          .innerJoin(
            PolicyChunkRunEntity,
            "source",
            "source.organization_id=embedding.organization_id AND source.id=embedding.chunk_run_id",
          )
          .where(
            "embedding.organization_id=:organizationId AND source.document_id=:documentId",
            { organizationId, documentId: id },
          )
          .orderBy("embedding.created_at", "DESC")
          .take(20)
          .getMany();
        return {
          runs: runs.map(({ attemptToken, ...run }) => {
            void attemptToken;
            return run;
          }),
        };
      },
    });
    return result;
  };
  return {
    accept,
    prepare,
    begin,
    pending,
    persist,
    finish,
    fail,
    terminal,
    inspect,
  };
};
export default createPolicyEmbeddingRepository;
