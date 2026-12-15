import { Worker, UnrecoverableError, DelayedError } from "bullmq";

import createDocumentProgressService from "@services/documentService/documentProgress.service";
import {
  DocumentProgressStage,
  DocumentStageStatus,
} from "@constants/document-progress.constants";
import createPolicyMetadataService from "@services/documentService/policyMetadata.service";
import {
  policyMetadataJobId,
  policyMetadataJobSchema,
} from "@src/jobs/policyMetadata.job";
import { POLICY_METADATA_VERSION } from "@constants/policy-metadata.constants";
import { DocumentEntity } from "@src/entities/document.entity";
import createTenantService from "@services/tenant.service";
import { requireEntityManager } from "@utils/entity-manager";
import createUnderwritingAssessmentRepository from "@repositories/underwritingAssessment.repository";
import createUnderwritingAssessmentWorkflow from "@services/underwritingAssessmentWorkflow.service";
import {
  assessmentJobSchema,
  assessmentJobId,
} from "@src/jobs/underwritingAssessment.job";
import createBorrowerExtractionRepository from "@repositories/borrowerExtraction.repository";
import createBorrowerDocumentProcessingService from "@services/documentService/borrowerDocumentProcessing.service";
import {
  borrowerExtractionJobSchema,
  borrowerExtractionJobId,
} from "@src/jobs/borrowerExtraction.job";
import createLocalPolicyIndexingService from "@services/localPolicyIndexing.service";
import createPolicyEmbeddingProvider from "@services/policyEmbeddingService/provider.service";
import createPolicyEmbeddingProcessing from "@services/policyEmbeddingService/processing.service";
import createPolicyEmbeddingRepository from "@repositories/policyEmbedding.repository";
import { EMBEDDING_ERRORS } from "@constants/policy-embedding.constants";
import {
  policyEmbeddingJobId,
  policyEmbeddingJobSchema,
} from "@src/jobs/policyEmbedding.job";
import {
  policyChunkJobId,
  policyChunkJobSchema,
} from "@src/jobs/policyChunk.job";
import createPolicyChunkRepository from "@repositories/policyChunk.repository";
import createPolicyChunkProcessingService from "@services/documentService/policyChunkProcessing.service";
import createJobProducer from "@src/queues/background.queue";
import { CHUNK_ERRORS } from "@constants/chunking.constants";
import { JobType, JobErrorCategory } from "@constants/job.constants";
import {
  policyDocumentJobSchema,
  policyDocumentJobId,
} from "@src/jobs/policyDocument.job";
import createPolicyDocumentProcessor from "@src/processors/policyDocument.processor";
import createExtractionRepository from "@repositories/extraction.repository";
import createTextractService from "@services/documentService/textract.service";
import { ProcessingDeferredError } from "@utils/processing-deferred-error";
import createProcessingRepository from "@repositories/processing.repository";
import type { WorkerDependencies } from "@src/types/job.types";
import { createRedisConnection } from "@utils/redis-connection";

const createWorkerService = ({
  config,
  database,
  storage,
  logger,
  textract,
}: WorkerDependencies) => {
  if (!config.redisUrl || !database.configured || !storage.configured)
    throw new Error(
      "Worker requires configured Redis, PostgreSQL and document storage",
    );
  const repository = createProcessingRepository({ database });
  const processor = createPolicyDocumentProcessor({
    repository,
    config,
    storage,
    logger,
    textract: textract ?? createTextractService({ config }),
    extractions: createExtractionRepository({ database }),
  });
  const chunks = createPolicyChunkRepository({ database });
  const chunkProcessor = createPolicyChunkProcessingService({
    config,
    repository: chunks,
    storage,
    logger,
  });
  const producer = createJobProducer({ config, logger });
  const metadata = createPolicyMetadataService({
    config,
    database,
    storage,
    producer,
  });
  const sessions = createTenantService(database);
  const embeddings = createPolicyEmbeddingRepository({ database });
  const embeddingProvider = createPolicyEmbeddingProvider({ config });
  const localIndexing = createLocalPolicyIndexingService({
    config,
    repository: embeddings,
    provider: embeddingProvider,
    producer,
  });
  const embeddingProcessor = createPolicyEmbeddingProcessing({
    config,
    repository: embeddings,
    provider: embeddingProvider,
    logger,
  });
  const borrowerProcessor = createBorrowerDocumentProcessingService({
    repository: createBorrowerExtractionRepository({ database }),
    config,
    storage,
    textract: textract ?? createTextractService({ config }),
  });
  const assessmentWorkflow = createUnderwritingAssessmentWorkflow({
    database,
    config,
    storage,
  });
  const worker = new Worker(
    config.policyQueueName,
    async (job, token) => {
      const progress = createDocumentProgressService({
        database,
        logger,
        publish: async (notice) => {
          await job.updateProgress(notice);
        },
      });
      const started = performance.now();
      let outcome = "failed";
      let domainStatus: string | null = null;
      try {
        if (job.name === JobType.EXTRACT_POLICY_METADATA) {
          const parsed = policyMetadataJobSchema.safeParse(job.data);
          if (!parsed.success || job.id !== policyMetadataJobId(parsed.data))
            throw new UnrecoverableError(JobErrorCategory.INVALID_PAYLOAD);
          const result = await metadata.process(parsed.data, progress, {
            attempt: job.attemptsMade + 1,
            maxAttempts: job.opts.attempts ?? 1,
          });
          outcome = "completed";
          domainStatus = result.status;
          return result;
        }
        if (job.name === JobType.ASSESS_LOAN_APPLICATION) {
          const payload = assessmentJobSchema.safeParse(job.data);
          if (!payload.success || job.id !== assessmentJobId(payload.data))
            throw new UnrecoverableError(JobErrorCategory.INVALID_PAYLOAD);
          const result = await assessmentWorkflow.process(payload.data);
          outcome = "completed";
          domainStatus = result.status;
          return result;
        }
        if (job.name === JobType.PROCESS_BORROWER_DOCUMENT) {
          const payload = borrowerExtractionJobSchema.safeParse(job.data);
          if (
            !payload.success ||
            job.id !== borrowerExtractionJobId(payload.data)
          )
            throw new UnrecoverableError(JobErrorCategory.INVALID_PAYLOAD);
          try {
            const result = await borrowerProcessor.process(payload.data);
            outcome = "completed";
            domainStatus = result.status;
            return result;
          } catch (error) {
            if (error instanceof ProcessingDeferredError) {
              await job.moveToDelayed(Date.now() + error.delayMs, token);
              throw new DelayedError();
            }
            throw error;
          }
        }
        const embeddingJob = job.name === JobType.EMBED_POLICY_CHUNKS;
        const chunkJob = job.name === JobType.CHUNK_POLICY_DOCUMENT;
        const parsed = (
          embeddingJob
            ? policyEmbeddingJobSchema
            : chunkJob
              ? policyChunkJobSchema
              : policyDocumentJobSchema
        ).safeParse(job.data);
        const context = {
          jobId: job.id,
          jobType: job.name,
          ...(parsed.success ? parsed.data : {}),
          attempt: job.attemptsMade + 1,
        };
        if (
          job.name !== JobType.PROCESS_POLICY_DOCUMENT &&
          !chunkJob &&
          !embeddingJob
        )
          throw new UnrecoverableError(JobErrorCategory.INVALID_PAYLOAD);
        logger.info("background_job", { ...context, operation: "start" });
        try {
          const input = {
            payload: job.data,
            jobId: job.id ?? "",
            attempt: job.attemptsMade + 1,
            maxAttempts: job.opts.attempts ?? 1,
          };
          const result = embeddingJob
            ? await embeddingProcessor.process(input)
            : chunkJob
              ? await chunkProcessor.process({ ...input, progress })
              : await processor.process({ ...input, progress });
          if (
            !chunkJob &&
            !embeddingJob &&
            parsed.success &&
            "documentId" in parsed.data
          ) {
            const sourcePayload = policyDocumentJobSchema.parse(parsed.data);
            const uploadFirst = await sessions.session({
              identity: { subject: "background-worker" },
              organizationId: parsed.data.tenantId,
              run: async (db) => {
                const document = await requireEntityManager(db)
                  .getRepository(DocumentEntity)
                  .findOneBy({
                    organizationId: parsed.data.tenantId,
                    id: sourcePayload.documentId,
                  });
                return document?.uploadFirst === true;
              },
            });
            if (uploadFirst) {
              await producer.enqueuePolicyMetadata({
                ...parsed.data,
                metadataVersion: POLICY_METADATA_VERSION,
              });
            } else {
              const payload = await chunks.prepare({
                payload: parsed.data,
                chunkingVersion: chunkProcessor.version,
              });
              if (payload) await producer.enqueuePolicyChunks(payload);
            }
          }
          if (chunkJob) {
            const payload = policyChunkJobSchema.parse(job.data);
            await localIndexing.index(payload);
          }
          logger.info("background_job", {
            ...context,
            operation: "finish",
            status: result.status,
          });
          outcome = "completed";
          domainStatus = result.status;
          return result;
        } catch (error) {
          if (error instanceof ProcessingDeferredError) {
            await job.moveToDelayed(Date.now() + error.delayMs, token);
            throw new DelayedError();
          }
          logger.error("background_job", {
            ...context,
            operation: "failed",
            errorCategory:
              error instanceof Error
                ? error.message
                : JobErrorCategory.INFRASTRUCTURE_UNAVAILABLE,
          });
          throw error;
        }
      } catch (error) {
        if (error instanceof DelayedError) outcome = "deferred";
        throw error;
      } finally {
        logger.info("background_job_duration", {
          jobId: job.id,
          jobType: job.name,
          outcome,
          domainStatus,
          attempt: job.attemptsMade + 1,
          durationMs: Math.round(performance.now() - started),
        });
      }
    },
    {
      prefix: config.jobQueuePrefix,
      connection: createRedisConnection({ url: config.redisUrl, worker: true }),
      concurrency: config.workerConcurrency,
      autorun: false,
    },
  );
  worker.on("error", () =>
    logger.error("background_worker", {
      operation: "connection",
      status: "unavailable",
    }),
  );
  worker.on("failed", (job, error) => {
    if (
      !job ||
      !(
        error instanceof UnrecoverableError ||
        job.attemptsMade >= (job.opts.attempts ?? 1) ||
        error.message.includes("stalled")
      )
    )
      return;
    if (job.name === JobType.ASSESS_LOAN_APPLICATION) {
      const parsed = assessmentJobSchema.safeParse(job.data);
      if (parsed.success && job.id === assessmentJobId(parsed.data))
        void createUnderwritingAssessmentRepository({ database })
          .terminal(parsed.data)
          .catch(() =>
            logger.error("assessment_failure_persistence", { jobId: job.id }),
          );
      return;
    }
    if (job.name === JobType.EMBED_POLICY_CHUNKS) {
      const parsed = policyEmbeddingJobSchema.safeParse(job.data);
      if (
        parsed.success &&
        job.id === policyEmbeddingJobId(parsed.data) &&
        error.message !== EMBEDDING_ERRORS.STALE.code
      )
        void embeddings
          .terminal(parsed.data)
          .catch(() =>
            logger.error("embedding_failure_persistence", { jobId: job.id }),
          );
      return;
    }
    if (job.name === JobType.CHUNK_POLICY_DOCUMENT) {
      const parsed = policyChunkJobSchema.safeParse(job.data);
      if (
        parsed.success &&
        job.id === policyChunkJobId(parsed.data) &&
        error.message !== CHUNK_ERRORS.STALE.code
      )
        void chunks
          .terminal(parsed.data)
          .then(() =>
            createDocumentProgressService({
              database,
              logger,
              publish: async (notice) => {
                await job.updateProgress(notice);
              },
            }).update({
              payload: {
                tenantId: parsed.data.tenantId,
                documentId: parsed.data.documentId,
              },
              update: {
                stage: DocumentProgressStage.CHUNKING,
                status: DocumentStageStatus.FAILED,
                errorCode: JobErrorCategory.INFRASTRUCTURE_UNAVAILABLE,
              },
            }),
          )
          .catch(() =>
            logger.error("chunk_failure_persistence", { jobId: job.id }),
          );
      return;
    }
    const parsed = policyDocumentJobSchema.safeParse(job.data);
    if (!parsed.success || job.id !== policyDocumentJobId(parsed.data)) return;
    void repository.failTerminal(parsed.data).catch(() =>
      logger.error("background_job", {
        jobId: job.id,
        operation: "persist_terminal_failure",
        errorCategory: JobErrorCategory.INFRASTRUCTURE_UNAVAILABLE,
      }),
    );
  });
  let stopping = false;
  const start = async () => {
    await database.check();
    await worker.waitUntilReady();
    void worker.run().catch(() =>
      logger.error("background_worker", {
        operation: "run",
        status: "failed",
      }),
    );
  };
  const ready = async () => {
    if (stopping || !worker.isRunning()) return false;
    try {
      const client = await worker.getBackend().client;
      if (client.status !== "ready") return false;
      await client.hget(worker.toKey("meta"), "opts.maxLenEvents");
      await database.check();
      return true;
    } catch {
      return false;
    }
  };
  const close = async () => {
    stopping = true;
    await worker.close();
    await producer.close();
  };
  return { start, ready, close };
};
export default createWorkerService;
