import { UnrecoverableError, Worker } from "bullmq";

import { loadConfig } from "@config";
import { createDatabase } from "@connection/database";
import { BACKGROUND_JOBS } from "@constants/background-job.constants";
import {
  createBackgroundJobFailures,
  enqueueOrRetryBackgroundJob,
} from "@services/background-job-failures.service";
import { POLICY_CHUNKING } from "@constants/policy-chunking.constants";
import { InvalidPolicyChunkingError } from "@utils/policy-chunking-error";
import { createPolicyChunkingService } from "@services/policy-chunking.service";
import { POLICY_ASSEMBLY } from "@constants/policy-assembly.constants";
import { POLICY_EXTRACTION } from "@constants/policy-extraction.constants";
import { POLICY_QUEUE } from "@constants/policy-queue.constants";
import createDocumentRepository from "@repositories/document.repository";
import { createPolicyAssemblyService } from "@services/policy-assembly.service";
import { createPolicyProcessingService } from "@services/policy-processing.service";
import { createPolicyRangeProcessingService } from "@services/policy-range-processing.service";
import { createPolicyQueue } from "@services/policy-queue.service";
import { InvalidPolicyPdfError } from "@services/pdf-inspection.service";
import type { PolicyInspectionJob } from "@src/types/policy-queue.types";
import { InvalidPolicyAssemblyError } from "@utils/policy-assembly-error";
import { createLogger } from "@utils/logger";

const config = loadConfig();
const logger = createLogger(config.logLevel);
if (
  !config.redisUrl ||
  !config.databaseUrl ||
  !config.s3BucketName ||
  !config.awsRegion
) {
  logger.error("Policy worker requires Redis, database and S3 configuration");
  process.exit(1);
}
const database = createDatabase(config.databaseUrl);
const { queue, connection } = createPolicyQueue(config.redisUrl);
const service = createPolicyProcessingService(
  createDocumentRepository(database),
  config.s3BucketName,
  config.awsRegion,
);
const rangeService = createPolicyRangeProcessingService(
  createDocumentRepository(database),
  config.s3BucketName,
  config.awsRegion,
);
const assemblyService = createPolicyAssemblyService(
  createDocumentRepository(database),
  config.s3BucketName,
  config.awsRegion,
);
const chunkingService = createPolicyChunkingService({
  repository: createDocumentRepository(database),
  bucket: config.s3BucketName,
  region: config.awsRegion,
});
const failures = createBackgroundJobFailures({
  queue,
  streamKey: "{" + queue.qualifiedName + "}:dlq",
  referenceId: (data) => data.documentId,
  alert: (failure) =>
    logger.error("Background job dead-lettered", { ...failure }),
});
const worker = new Worker<PolicyInspectionJob>(
  POLICY_QUEUE.NAME,
  async (job) => {
    try {
      if (job.name === POLICY_CHUNKING.JOB) {
        if (job.data.generation === undefined)
          throw new UnrecoverableError(BACKGROUND_JOBS.PERMANENT_FAILURE);
        await chunkingService.chunk(
          { documentId: job.data.documentId, generation: job.data.generation },
          job.attemptsMade + 1 >= POLICY_QUEUE.ATTEMPTS,
        );
        return;
      }
      if (job.name === POLICY_ASSEMBLY.JOB) {
        if (job.data.generation === undefined)
          throw new UnrecoverableError(BACKGROUND_JOBS.PERMANENT_FAILURE);
        await assemblyService.assemble(
          { documentId: job.data.documentId, generation: job.data.generation },
          job.attemptsMade + 1 >= POLICY_QUEUE.ATTEMPTS,
        );
        return;
      }
      if (job.name === POLICY_EXTRACTION.RANGE_JOB) {
        if (
          job.data.rangeIndex === undefined ||
          job.data.generation === undefined
        )
          throw new UnrecoverableError(BACKGROUND_JOBS.PERMANENT_FAILURE);
        await rangeService.processRange(
          {
            documentId: job.data.documentId,
            rangeIndex: job.data.rangeIndex,
            generation: job.data.generation,
          },
          job.attemptsMade + 1 >= POLICY_QUEUE.ATTEMPTS,
        );
        return;
      }
      const result = await service.processDocument(
        job.data.documentId,
        job.attemptsMade + 1 >= POLICY_QUEUE.ATTEMPTS,
      );
      if (result)
        logger.info("Policy PDF inspected", {
          documentId: job.data.documentId,
          pageCount: result.pageCount,
          pagesWithText: result.pagesWithText,
        });
    } catch (error) {
      if (
        error instanceof InvalidPolicyAssemblyError ||
        error instanceof InvalidPolicyChunkingError
      )
        throw new UnrecoverableError(BACKGROUND_JOBS.PERMANENT_FAILURE);
      if (error instanceof UnrecoverableError) throw error;
      if (error instanceof InvalidPolicyPdfError)
        throw new UnrecoverableError(BACKGROUND_JOBS.PERMANENT_FAILURE);
      throw new Error("Policy processing failed", { cause: error });
    }
  },
  {
    prefix: POLICY_QUEUE.PREFIX,
    connection: { ...connection, maxRetriesPerRequest: null },
    concurrency: POLICY_EXTRACTION.WORKER_CONCURRENCY,
  },
);
worker.on("error", () =>
  logger.warn("Policy worker connection or runtime error"),
);
worker.on("failed", (job) => {
  logger.warn("Policy inspection attempt failed", {
    documentId: job?.data.documentId,
  });
  if (job?.id)
    void failures.record(job.id).catch(() =>
      logger.error("Background dead-letter recording failed", {
        jobId: job.id,
      }),
    );
});
let recovering = false;
let stopping = false;
const recover = async () => {
  if (recovering || stopping) return;
  recovering = true;
  try {
    await failures.recover();
    const documents = await service.findRecoverable();
    for (const document of documents) {
      await enqueueOrRetryBackgroundJob(queue, document.id, () =>
        queue.add(
          POLICY_QUEUE.INSPECT_JOB,
          { documentId: document.id },
          { jobId: document.id },
        ),
      );
    }
    const chunking = await chunkingService.findChunkable();
    for (const document of chunking) {
      const job = await chunkingService.prepare(document.id);
      if (!job) continue;
      const jobId = "chunk-" + job.documentId + "-" + job.generation;
      await enqueueOrRetryBackgroundJob(queue, jobId, () =>
        queue.add(POLICY_CHUNKING.JOB, job, { jobId }),
      );
    }
    const assembling = await assemblyService.findAssemblable();
    for (const document of assembling) {
      const job = await assemblyService.prepare(document.id);
      if (!job) continue;
      const jobId = "assemble-" + job.documentId + "-" + job.generation;
      await enqueueOrRetryBackgroundJob(queue, jobId, () =>
        queue.add(POLICY_ASSEMBLY.JOB, job, { jobId }),
      );
    }
    const extracting = await rangeService.findExtractable();
    for (const document of extracting) {
      try {
        const ranges = await rangeService.dispatch(document.id);
        for (
          let offset = 0;
          offset < ranges.length;
          offset += POLICY_EXTRACTION.DISPATCH_BATCH
        ) {
          const batch = ranges.slice(
            offset,
            offset + POLICY_EXTRACTION.DISPATCH_BATCH,
          );
          await queue.addBulk(
            batch.map((data) => ({
              name: POLICY_EXTRACTION.RANGE_JOB,
              data,
              opts: {
                jobId:
                  "range-" +
                  data.documentId +
                  "-" +
                  data.generation +
                  "-" +
                  data.rangeIndex,
              },
            })),
          );
        }
      } catch {
        logger.warn("Policy range dispatch failed", {
          documentId: document.id,
        });
      }
    }
  } catch {
    logger.warn("Policy queue recovery scan failed");
  } finally {
    recovering = false;
  }
};
const timer = setInterval(
  () => void recover(),
  POLICY_QUEUE.RECOVERY_INTERVAL_MS,
);
timer.unref();
void recover();
logger.info("Policy inspection worker started");
const shutdown = async () => {
  if (stopping) return;
  stopping = true;
  clearInterval(timer);
  try {
    await worker.close();
    await queue.close();
    await database.close();
  } catch {
    process.exitCode = 1;
  }
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
