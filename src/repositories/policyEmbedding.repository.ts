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
import { UUID_NAMESPACE } from "@constants/operator.constants";
import { recordAuditEvent } from "@repositories/audit.repository";
import createSessionService from "@services/session.service";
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
  const sessions = createSessionService(database);
  const current = async ({ manager, documentId }: CurrentAcceptanceInput) => {
    const result = await manager
      .getRepository(PolicyChunkAcceptanceEntity)
      .createQueryBuilder("acceptance")
      .innerJoin(
        PolicyChunkRunEntity,
        "source",
        "source.id=acceptance.chunk_run_id",
      )
      .where("source.document_id=:documentId", { documentId })
      .orderBy("acceptance.created_at", "DESC")
      .addOrderBy("acceptance.id", "DESC")
      .getOne();
    return result;
  };
  const accept = async ({ id, chunkRunId, reason }: AcceptChunksInput) => {
    const result = await sessions.run({
      run: async (db, actor) => {
        const manager = requireEntityManager(db);
        const chunkRun = await manager
          .getRepository(PolicyChunkRunEntity)
          .findOne({
            where: {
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
        const acceptanceId = uuid(`accept:${chunkRun.id}`, UUID_NAMESPACE);
        const existing = await repository.findOneBy({
          id: acceptanceId,
        });
        if (existing)
          return { id: existing.id, chunkRunId: existing.chunkRunId };
        await repository.insert({
          id: acceptanceId,
          chunkRunId,
          actorSubject: actor.subject,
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
    id,
    chunkRunId,
    profile,
  }: PrepareEmbeddingsInput) => {
    const result = await sessions.run({
      run: async (db, actor) => {
        const manager = requireEntityManager(db);
        const acceptance = await current({
          manager,
          documentId: id,
        });
        const source = await manager
          .getRepository(PolicyChunkRunEntity)
          .findOneBy({
            id: chunkRunId,
            documentId: id,
            status: ChunkRunStatus.CHUNKED,
          });
        if (!source || acceptance?.chunkRunId !== chunkRunId) {
          const { code, message } = INELIGIBLE;
          throwError(422, code, message);
        }
        const runId = uuid(`embed:${chunkRunId}:${profile.id}`, UUID_NAMESPACE);
        const runs = manager.getRepository(PolicyEmbeddingRunEntity);
        const existing = await runs.findOneBy({ id: runId });
        if (!existing) {
          await runs.insert({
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
        return { runId };
      },
    });
    return result;
  };
  const mutate = async <T>({ run }: EmbeddingMutation<T>) => {
    const result = await sessions.run({
      run: async (db) => {
        const value = await run(requireEntityManager(db));
        return value;
      },
    });
    return result;
  };
  const load = async ({ manager, payload, token }: EmbeddingLoadInput) => {
    const run = await manager.getRepository(PolicyEmbeddingRunEntity).findOne({
      where: { id: payload.runId },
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
      run: async (manager) => {
        const repository = manager.getRepository(PolicyEmbeddingRunEntity);
        const run = await repository.findOne({
          where: { id: payload.runId },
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
            id: run.chunkRunId,
            status: ChunkRunStatus.CHUNKED,
          });
        if (!source) {
          const { code, message } = INELIGIBLE;
          throwError(422, code, message);
        }
        const acceptance = await current({
          manager,
          documentId: source.documentId,
        });
        if (acceptance?.id !== run.acceptanceId) {
          const { code, message } = INELIGIBLE;
          throwError(422, code, message);
        }
        await repository.update(
          { id: run.id },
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
            runId: run.chunkRunId,
          });
        return { ...run, chunkCount };
      },
    });
    return result;
  };
  const pending: EmbeddingRepository["pending"] = async (input) => {
    const result = await mutate({
      run: async (manager) => {
        const run = await load({ ...input, manager });
        const chunks = await manager
          .getRepository(PolicyDocumentChunkEntity)
          .createQueryBuilder("chunk")
          .leftJoin(
            PolicyVectorEntity,
            "vector",
            "vector.chunk_id=chunk.id AND vector.embedding_run_id=:runId",
            { runId: run.id },
          )
          .where("chunk.run_id=:chunkRunId AND vector.id IS NULL", {
            chunkRunId: run.chunkRunId,
          })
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
      run: async (manager) => {
        const run = await load({ ...input, manager });
        if (
          input.chunks.length !== input.vectors.length ||
          !input.chunks.length ||
          input.chunks.some(
            (chunk, index) =>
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
              id: uuid(`${run.id}:${chunk.id}`, UUID_NAMESPACE),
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
      run: async (manager) => {
        const run = await load({ ...input, manager });
        const total = await manager
          .getRepository(PolicyDocumentChunkEntity)
          .countBy({
            runId: run.chunkRunId,
          });
        const indexed = await manager
          .getRepository(PolicyVectorEntity)
          .countBy({
            embeddingRunId: run.id,
          });
        if (!total || indexed !== total) return false;
        await manager.getRepository(PolicyEmbeddingRunEntity).update(
          { id: run.id },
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
      run: async (manager) => {
        await manager.getRepository(PolicyEmbeddingRunEntity).update(
          {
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
      run: async (manager) => {
        const repository = manager.getRepository(PolicyEmbeddingRunEntity);
        const run = await repository.findOne({
          where: { id: payload.runId },
          lock: { mode: "pessimistic_write" },
        });
        if (run && run.status !== EmbeddingStatus.EMBEDDED)
          await repository.update(
            { id: run.id },
            {
              status: EmbeddingStatus.FAILED,
              errorCode: EMBEDDING_ERRORS.UNAVAILABLE.code,
              updatedAt: new Date(),
            },
          );
      },
    });
  };
  const inspect = async ({ id }: DocumentSelection) => {
    const result = await sessions.run({
      run: async (db) => {
        const manager = requireEntityManager(db);
        const runs = await manager
          .getRepository(PolicyEmbeddingRunEntity)
          .createQueryBuilder("embedding")
          .innerJoin(
            PolicyChunkRunEntity,
            "source",
            "source.id=embedding.chunk_run_id",
          )
          .where("source.document_id=:documentId", { documentId: id })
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
