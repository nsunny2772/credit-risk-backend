import { Queue } from "bullmq";
import { z } from "zod";

import {
  policyMetadataJobId,
  policyMetadataJobSchema,
} from "@src/jobs/policyMetadata.job";
import type { MetadataJob } from "@src/types/policy-metadata.types";
import type {
  QueueInspectionInput,
  QueueInspection,
} from "@src/types/operations.types";
import type { AssessmentJob } from "@src/types/underwriting-assessment.types";
import {
  assessmentJobSchema,
  assessmentJobId,
} from "@src/jobs/underwritingAssessment.job";
import type { BorrowerExtractionJob } from "@src/types/borrower-extraction.types";
import {
  borrowerExtractionJobSchema,
  borrowerExtractionJobId,
} from "@src/jobs/borrowerExtraction.job";
import {
  policyChunkJobSchema,
  policyChunkJobId,
} from "@src/jobs/policyChunk.job";
import type { ChunkJob, ChunkJobProducer } from "@src/types/chunking.types";
import {
  policyEmbeddingJobId,
  policyEmbeddingJobSchema,
} from "@src/jobs/policyEmbedding.job";
import type { EmbeddingJob } from "@src/types/policy-embedding.types";
import { JobType, JOB_ERRORS } from "@constants/job.constants";
import {
  policyDocumentJobId,
  policyDocumentJobSchema,
} from "@src/jobs/policyDocument.job";
import type {
  JobProducerDependencies,
  ProcessPolicyDocumentJob,
} from "@src/types/job.types";
import { createLogger } from "@utils/logger";
import { createRedisConnection } from "@utils/redis-connection";
import { throwError } from "@utils/throw-error";

const { QUEUE_NOT_CONFIGURED, QUEUE_UNAVAILABLE } = JOB_ERRORS;
const createJobProducer = ({
  config,
  logger = createLogger(config.logLevel),
}: JobProducerDependencies): ChunkJobProducer => {
  const queue = config.redisUrl
    ? new Queue<
        | MetadataJob
        | ProcessPolicyDocumentJob
        | ChunkJob
        | EmbeddingJob
        | AssessmentJob
        | BorrowerExtractionJob
      >(config.policyQueueName, {
        prefix: config.jobQueuePrefix,
        connection: createRedisConnection({ url: config.redisUrl }),
        defaultJobOptions: {
          attempts: config.jobMaxAttempts,
          backoff: { type: "exponential", delay: config.jobBackoffMs },
          removeOnComplete: false,
          removeOnFail: false,
        },
      })
    : undefined;
  queue?.on("error", () =>
    logger.error("background_queue", {
      operation: "connection",
      status: "unavailable",
    }),
  );
  const enqueuePolicyDocument = async (input: ProcessPolicyDocumentJob) => {
    if (!queue) {
      const { code, message } = QUEUE_NOT_CONFIGURED;
      throwError(503, code, message);
    }
    const payload = policyDocumentJobSchema.parse(input);
    try {
      const jobId = policyDocumentJobId(payload);
      const existing = await queue.getJob(jobId);
      if (existing && (await existing.getState()) === "failed")
        await existing.retry("failed", { resetAttemptsMade: true });
      else await queue.add(JobType.PROCESS_POLICY_DOCUMENT, payload, { jobId });
    } catch {
      const { code, message } = QUEUE_UNAVAILABLE;
      throwError(503, code, message);
    }
  };
  const enqueuePolicyMetadata = async (input: MetadataJob) => {
    if (!queue) {
      const { code, message } = QUEUE_NOT_CONFIGURED;
      throwError(503, code, message);
    }
    const payload = policyMetadataJobSchema.parse(input);
    const jobId = policyMetadataJobId(payload);
    try {
      const existing = await queue.getJob(jobId);
      if (existing) {
        const state = await existing.getState();
        if (state === "failed" || state === "completed")
          await existing.retry(state, { resetAttemptsMade: true });
      } else
        await queue.add(JobType.EXTRACT_POLICY_METADATA, payload, { jobId });
    } catch {
      const { code, message } = QUEUE_UNAVAILABLE;
      throwError(503, code, message);
    }
  };
  const enqueuePolicyChunks = async (input: ChunkJob) => {
    if (!queue) {
      const { code, message } = QUEUE_NOT_CONFIGURED;
      throwError(503, code, message);
    }
    const payload = policyChunkJobSchema.parse(input);
    try {
      const jobId = policyChunkJobId(payload);
      const existing = await queue.getJob(jobId);
      if (existing && (await existing.getState()) === "failed")
        await existing.retry("failed", { resetAttemptsMade: true });
      else await queue.add(JobType.CHUNK_POLICY_DOCUMENT, payload, { jobId });
    } catch {
      const { code, message } = QUEUE_UNAVAILABLE;
      throwError(503, code, message);
    }
  };
  const enqueuePolicyEmbeddings = async (input: EmbeddingJob) => {
    if (!queue) {
      const { code, message } = QUEUE_NOT_CONFIGURED;
      throwError(503, code, message);
    }
    const payload = policyEmbeddingJobSchema.parse(input);
    const jobId = policyEmbeddingJobId(payload);
    try {
      const existing = await queue.getJob(jobId);
      if (existing && (await existing.getState()) === "failed")
        await existing.retry("failed", { resetAttemptsMade: true });
      else await queue.add(JobType.EMBED_POLICY_CHUNKS, payload, { jobId });
    } catch {
      const { code, message } = QUEUE_UNAVAILABLE;
      throwError(503, code, message);
    }
  };
  const enqueueBorrowerExtraction = async (input: BorrowerExtractionJob) => {
    if (!queue) {
      const { code, message } = QUEUE_NOT_CONFIGURED;
      throwError(503, code, message);
    }
    const payload = borrowerExtractionJobSchema.parse(input);
    const jobId = borrowerExtractionJobId(payload);
    try {
      const existing = await queue.getJob(jobId);
      if (existing && (await existing.getState()) === "failed")
        await existing.retry("failed", { resetAttemptsMade: true });
      else
        await queue.add(JobType.PROCESS_BORROWER_DOCUMENT, payload, { jobId });
    } catch {
      const { code, message } = QUEUE_UNAVAILABLE;
      throwError(503, code, message);
    }
  };
  const enqueueAssessment = async (input: AssessmentJob) => {
    if (!queue) {
      const { code, message } = QUEUE_NOT_CONFIGURED;
      throwError(503, code, message);
    }
    const payload = assessmentJobSchema.parse(input);
    const jobId = assessmentJobId(payload);
    try {
      const existing = await queue.getJob(jobId);
      if (existing && (await existing.getState()) === "failed")
        await existing.retry("failed", { resetAttemptsMade: true });
      else await queue.add(JobType.ASSESS_LOAN_APPLICATION, payload, { jobId });
    } catch {
      const { code, message } = QUEUE_UNAVAILABLE;
      throwError(503, code, message);
    }
  };
  const ready = async () => {
    if (!queue) return false;
    try {
      const client = await queue.getBackend().client;
      if (client.status !== "ready") return false;
      await client.hget(queue.toKey("meta"), "opts.maxLenEvents");
      return true;
    } catch {
      return false;
    }
  };
  const inspect = async ({
    organizationId,
    state,
  }: QueueInspectionInput): Promise<QueueInspection> => {
    if (!queue) {
      const { code, message } = QUEUE_NOT_CONFIGURED;
      throwError(503, code, message);
    }
    const records = await queue.getJobs([state], 0, 99, false);
    const jobs = records
      .filter(
        (job) =>
          z.object({ tenantId: z.literal(organizationId) }).safeParse(job.data)
            .success,
      )
      .map((job) => ({
        id: job.id ?? "",
        type: job.name,
        state,
        attempts: job.attemptsMade,
        errorCode: job.failedReason
          ? /^[A-Z][A-Z0-9_]{0,100}$/.test(job.failedReason)
            ? job.failedReason
            : "JOB_FAILED"
          : null,
      }));
    return { jobs, sampled: true, scanned: records.length };
  };
  const close = async () => {
    await queue?.close();
  };
  return {
    ready,
    inspect,
    enqueueAssessment,
    enqueueBorrowerExtraction,
    enqueuePolicyDocument,
    enqueuePolicyMetadata,
    enqueuePolicyChunks,
    enqueuePolicyEmbeddings,
    close,
  };
};
export default createJobProducer;
