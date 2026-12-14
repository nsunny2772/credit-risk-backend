import { createHash } from "node:crypto";

import { Not, IsNull, MoreThan } from "typeorm";
import { v5 as uuid } from "uuid";

import { recordAuditEvent } from "@repositories/audit.repository";
import { DocumentRemovalEntity } from "@src/entities/documentRemoval.entity";
import { DocumentEntity } from "@src/entities/document.entity";
import { PolicyMetadataEntity } from "@src/entities/policyMetadata.entity";
import { PolicyChunkAcceptanceEntity } from "@src/entities/policyChunkAcceptance.entity";
import { MetadataStatus } from "@constants/policy-metadata.constants";
import type { MetadataChunkEligibilityInput } from "@src/types/policy-metadata.types";
import {
  CHUNK_ERRORS,
  ChunkRunStatus,
  ChunkType,
  MAX_CHUNKS,
} from "@constants/chunking.constants";
import { ProcessingStatus } from "@constants/job.constants";
import { PolicyChunkRunEntity } from "@src/entities/policyChunkRun.entity";
import { PolicyDocumentChunkEntity } from "@src/entities/policyDocumentChunk.entity";
import { PolicyExtractionEntity } from "@src/entities/policyExtraction.entity";
import { ProcessingEntity } from "@src/entities/processing.entity";
import createTenantService from "@services/tenant.service";
import type {
  ChunkRepository,
  ChunkRepositoryDependencies,
  ChunkMutation,
  PrepareChunksInput,
  ChunkAttempt,
  CompleteChunksInput,
  FailChunksInput,
  ChunkJob,
  ChunkSelection,
} from "@src/types/chunking.types";
import { requireEntityManager } from "@utils/entity-manager";
import { throwError } from "@utils/throw-error";

const { INELIGIBLE, STALE, NOT_FOUND } = CHUNK_ERRORS;
const createPolicyChunkRepository = ({
  database,
}: ChunkRepositoryDependencies): ChunkRepository => {
  const tenants = createTenantService(database);
  const mutate = async <T>({ payload, run }: ChunkMutation<T>) => {
    const result = await tenants.session({
      identity: { subject: "background-worker" },
      organizationId: payload.tenantId,
      run: async (db) => {
        const value = await run(requireEntityManager(db), db);
        return value;
      },
    });
    return result;
  };
  const usableExtraction = async ({
    manager,
    extraction,
  }: MetadataChunkEligibilityInput) => {
    if (!extraction) return false;
    const document = await manager.getRepository(DocumentEntity).findOneBy({
      organizationId: extraction.organizationId,
      id: extraction.documentId,
    });
    if (!document?.uploadFirst)
      return extraction.quality?.status === ProcessingStatus.PARSED;
    const metadata = await manager
      .getRepository(PolicyMetadataEntity)
      .findOneBy({
        organizationId: extraction.organizationId,
        documentId: extraction.documentId,
        extractionId: extraction.id,
        policyVersionId: extraction.policyVersionId,
        status: MetadataStatus.READY,
      });
    return Boolean(
      metadata &&
      (extraction.quality?.status === ProcessingStatus.PARSED ||
        metadata.extractionConfirmed),
    );
  };
  const prepare = async ({ payload, chunkingVersion }: PrepareChunksInput) => {
    const result = await mutate({
      payload,
      run: async (manager) => {
        if (
          await manager.getRepository(DocumentRemovalEntity).existsBy({
            organizationId: payload.tenantId,
            documentId: payload.documentId,
          })
        )
          return null;
        const processing = await manager
          .getRepository(ProcessingEntity)
          .findOne({
            where: {
              organizationId: payload.tenantId,
              documentId: payload.documentId,
              policyId: payload.policyId,
              policyVersionId: payload.policyVersionId,
            },
            lock: { mode: "pessimistic_write" },
          });
        if (!processing) {
          const { code, message } = INELIGIBLE;
          throwError(422, code, message);
        }
        const extraction = await manager
          .getRepository(PolicyExtractionEntity)
          .findOne({
            where: {
              organizationId: payload.tenantId,
              documentId: payload.documentId,
              policyVersionId: payload.policyVersionId,
              normalizedKey: Not(IsNull()),
            },
            order: { requestedAt: "DESC" },
          });
        if (!extraction || !(await usableExtraction({ manager, extraction })))
          return null;
        const runId = uuid(
          `${extraction.id}:${chunkingVersion}`,
          payload.tenantId,
        );
        await manager
          .getRepository(PolicyChunkRunEntity)
          .createQueryBuilder()
          .insert()
          .values({
            organizationId: payload.tenantId,
            id: runId,
            extractionId: extraction.id,
            documentId: payload.documentId,
            policyId: payload.policyId,
            policyVersionId: payload.policyVersionId,
            pipelineVersion: extraction.pipelineVersion,
            chunkingVersion,
          })
          .orIgnore()
          .execute();
        return {
          ...payload,
          extractionId: extraction.id,
          runId,
          chunkingVersion,
        };
      },
    });
    return result;
  };
  const begin = async ({ payload, token, attempt }: ChunkAttempt) => {
    const result = await mutate({
      payload,
      run: async (manager) => {
        const run = await manager.getRepository(PolicyChunkRunEntity).findOne({
          where: {
            organizationId: payload.tenantId,
            id: payload.runId,
            documentId: payload.documentId,
            policyId: payload.policyId,
            policyVersionId: payload.policyVersionId,
            extractionId: payload.extractionId,
            chunkingVersion: payload.chunkingVersion,
          },
          lock: { mode: "pessimistic_write" },
        });
        if (!run) {
          const { code, message } = INELIGIBLE;
          throwError(422, code, message);
        }
        const removed = await manager
          .getRepository(DocumentRemovalEntity)
          .existsBy({
            organizationId: payload.tenantId,
            documentId: payload.documentId,
          });
        if (removed) {
          const { code, message } = INELIGIBLE;
          throwError(422, code, message);
        }
        if (run.status === ChunkRunStatus.CHUNKED) return null;
        const extraction = await manager
          .getRepository(PolicyExtractionEntity)
          .findOneBy({
            organizationId: payload.tenantId,
            id: run.extractionId,
            documentId: run.documentId,
            policyVersionId: run.policyVersionId,
          });
        if (
          !extraction?.normalizedKey ||
          !(await usableExtraction({ manager, extraction })) ||
          extraction.pipelineVersion !== run.pipelineVersion
        ) {
          const { code, message } = INELIGIBLE;
          throwError(422, code, message);
        }
        await manager.getRepository(PolicyChunkRunEntity).update(
          { organizationId: payload.tenantId, id: run.id },
          {
            status: ChunkRunStatus.CHUNKING,
            attemptToken: token,
            attempt,
            errorCode: null,
            updatedAt: new Date(),
          },
        );
        await manager.getRepository(ProcessingEntity).update(
          {
            organizationId: payload.tenantId,
            documentId: payload.documentId,
          },
          {
            status: ProcessingStatus.CHUNKING,
            attemptToken: token,
            errorCategory: null,
            updatedAt: new Date(),
          },
        );
        return { run, extraction };
      },
    });
    return result;
  };
  const complete = async ({
    payload,
    token,
    chunks,
    durationMs,
    tokenizerVersion,
    pageCount,
  }: CompleteChunksInput) => {
    const result = await mutate({
      payload,
      run: async (manager, db) => {
        const runs = manager.getRepository(PolicyChunkRunEntity);
        const run = await runs.findOne({
          where: { organizationId: payload.tenantId, id: payload.runId },
          lock: { mode: "pessimistic_write" },
        });
        if (run?.status === ChunkRunStatus.CHUNKED && run.metrics)
          return run.metrics;
        if (
          !run ||
          run.attemptToken !== token ||
          run.status !== ChunkRunStatus.CHUNKING
        ) {
          const { code, message } = STALE;
          throwError(409, code, message);
        }
        if (
          !chunks.length ||
          chunks.length > MAX_CHUNKS ||
          chunks.some(
            (chunk, index) =>
              chunk.chunkIndex !== index ||
              chunk.tokenCount <= 0 ||
              !chunk.text.trim() ||
              !chunk.sourceElementIds.length,
          )
        ) {
          const { code, message } = CHUNK_ERRORS.INVALID;
          throwError(422, code, message);
        }
        const metrics = {
          numberOfChunks: chunks.length,
          averageTokensPerChunk:
            chunks.reduce((sum, chunk) => sum + chunk.tokenCount, 0) /
            chunks.length,
          minimumTokens: Math.min(...chunks.map((chunk) => chunk.tokenCount)),
          maximumTokens: Math.max(...chunks.map((chunk) => chunk.tokenCount)),
          tableChunkCount: chunks.filter(
            (chunk) => chunk.type === ChunkType.TABLE,
          ).length,
          pageCount,
          processingDuration: durationMs,
        };
        const entities = chunks.map((chunk) => ({
          ...chunk,
          organizationId: payload.tenantId,
          id: uuid(`${run.id}:${chunk.chunkIndex}`, payload.tenantId),
          runId: run.id,
          contentSha256: createHash("sha256").update(chunk.text).digest("hex"),
        }));
        for (let index = 0; index < entities.length; index += 200)
          await manager
            .getRepository(PolicyDocumentChunkEntity)
            .insert(entities.slice(index, index + 200));
        await runs.update(
          { organizationId: payload.tenantId, id: run.id },
          {
            status: ChunkRunStatus.CHUNKED,
            metrics,
            tokenizerVersion,
            updatedAt: new Date(),
          },
        );
        const original = await manager.getRepository(DocumentEntity).findOneBy({
          organizationId: payload.tenantId,
          id: payload.documentId,
        });
        if (original?.uploadFirst) {
          await manager
            .getRepository(PolicyChunkAcceptanceEntity)
            .createQueryBuilder()
            .insert()
            .values({
              organizationId: payload.tenantId,
              id: uuid(`accept:${run.id}`, payload.tenantId),
              chunkRunId: run.id,
              actorSubject: "background-worker",
              reason:
                "Automatic structural validation; not policy approval or rule activation",
            })
            .orIgnore()
            .execute();
          await recordAuditEvent({
            db,
            actor: {
              subject: "background-worker",
              organizationId: payload.tenantId,
              role: "admin",
            },
            action: "policy_chunks.automatically_validated",
            resourceId: run.id,
          });
        }
        await manager.getRepository(ProcessingEntity).update(
          {
            organizationId: payload.tenantId,
            documentId: payload.documentId,
            attemptToken: token,
          },
          {
            status: ProcessingStatus.CHUNKED,
            errorCategory: null,
            updatedAt: new Date(),
          },
        );
        return metrics;
      },
    });
    return result;
  };
  const fail = async ({ payload, token, terminal, code }: FailChunksInput) => {
    await mutate({
      payload,
      run: async (manager) => {
        const result = await manager.getRepository(PolicyChunkRunEntity).update(
          {
            organizationId: payload.tenantId,
            id: payload.runId,
            attemptToken: token,
            status: ChunkRunStatus.CHUNKING,
          },
          {
            status: terminal ? ChunkRunStatus.FAILED : ChunkRunStatus.PENDING,
            errorCode: code,
            updatedAt: new Date(),
          },
        );
        if (result.affected)
          await manager.getRepository(ProcessingEntity).update(
            {
              organizationId: payload.tenantId,
              documentId: payload.documentId,
              attemptToken: token,
            },
            {
              status: terminal
                ? ProcessingStatus.FAILED
                : ProcessingStatus.PARSED,
              updatedAt: new Date(),
            },
          );
      },
    });
  };
  const terminal = async (payload: ChunkJob) => {
    await mutate({
      payload,
      run: async (manager) => {
        const runs = manager.getRepository(PolicyChunkRunEntity);
        const run = await runs.findOne({
          where: { organizationId: payload.tenantId, id: payload.runId },
          lock: { mode: "pessimistic_write" },
        });
        if (!run || run.status === ChunkRunStatus.CHUNKED) return;
        await runs.update(
          { organizationId: payload.tenantId, id: run.id },
          {
            status: ChunkRunStatus.FAILED,
            errorCode: CHUNK_ERRORS.UNAVAILABLE.code,
            updatedAt: new Date(),
          },
        );
        if (run.attemptToken)
          await manager.getRepository(ProcessingEntity).update(
            {
              organizationId: payload.tenantId,
              documentId: payload.documentId,
              attemptToken: run.attemptToken,
            },
            { status: ProcessingStatus.FAILED, updatedAt: new Date() },
          );
      },
    });
  };
  const inspect = async ({
    identity,
    organizationId,
    id,
    runId,
    after,
  }: ChunkSelection) => {
    const result = await tenants.authorized({
      identity,
      organizationId,
      allowed: ["owner", "admin", "analyst", "reviewer"],
      run: async (db) => {
        const manager = requireEntityManager(db);
        const runs = await manager.getRepository(PolicyChunkRunEntity).find({
          where: {
            organizationId,
            documentId: id,
            ...(runId ? { id: runId } : {}),
          },
          order: { createdAt: "DESC" },
          take: 20,
        });
        const run = runs[0];
        if (!run) {
          const { code, message } = NOT_FOUND;
          throwError(404, code, message);
        }
        const chunks = await manager
          .getRepository(PolicyDocumentChunkEntity)
          .find({
            where: {
              organizationId,
              runId: run.id,
              ...(after !== undefined ? { chunkIndex: MoreThan(after) } : {}),
            },
            order: { chunkIndex: "ASC" },
            take: 51,
          });
        const page = chunks.slice(0, 50);
        return {
          run: {
            id: run.id,
            documentId: run.documentId,
            policyId: run.policyId,
            policyVersionId: run.policyVersionId,
            extractionId: run.extractionId,
            pipelineVersion: run.pipelineVersion,
            chunkingVersion: run.chunkingVersion,
            status: run.status,
            metrics: run.metrics,
            tokenizerVersion: run.tokenizerVersion,
            errorCode: run.errorCode,
          },
          runs: runs.map((value) => ({
            id: value.id,
            chunkingVersion: value.chunkingVersion,
            status: value.status,
          })),
          chunks: page,
          nextCursor: chunks.length > 50 ? page.at(-1)?.chunkIndex : null,
        };
      },
    });
    return result;
  };
  return { prepare, begin, complete, fail, terminal, inspect };
};
export default createPolicyChunkRepository;
