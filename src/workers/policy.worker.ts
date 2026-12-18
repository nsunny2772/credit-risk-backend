import { UnrecoverableError, Worker } from "bullmq";

import { loadConfig } from "@config";
import { createDatabase } from "@connection/database";
import { BACKGROUND_JOBS } from "@constants/background-job.constants";
import {
  createBackgroundJobFailures,
  enqueueOrRetryBackgroundJob,
} from "@services/background-job-failures.service";
import { POLICY_QUEUE } from "@constants/policy-queue.constants";
import createDocumentRepository from "@repositories/document.repository";
import { createPolicyProcessingService } from "@services/policy-processing.service";
import { createPolicyQueue } from "@services/policy-queue.service";
import { InvalidPolicyPdfError } from "@services/pdf-inspection.service";
import type { PolicyInspectionJob } from "@src/types/policy-queue.types";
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
      if (error instanceof InvalidPolicyPdfError)
        throw new UnrecoverableError(BACKGROUND_JOBS.PERMANENT_FAILURE);
      throw new Error("Policy processing failed", { cause: error });
    }
  },
  {
    prefix: POLICY_QUEUE.PREFIX,
    connection: { ...connection, maxRetriesPerRequest: null },
    concurrency: 1,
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
