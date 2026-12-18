import { createHash } from "node:crypto";

import type { Queue } from "bullmq";

import {
  BACKGROUND_JOBS,
  BackgroundFailureCategory,
} from "@constants/background-job.constants";
import type {
  BackgroundFailure,
  DeadLetterOptions,
} from "@src/types/background-job.types";

// Write the failure and its deduplication marker atomically. The stream is bounded.
const DEAD_LETTER_SCRIPT = `
if redis.call('EXISTS', KEYS[2]) == 1 then return 0 end
redis.call('XADD', KEYS[1], 'MAXLEN', '~', ARGV[2], '*', 'failure', ARGV[3])
redis.call('SET', KEYS[2], '1', 'EX', ARGV[1])
return 1
`;

export const createBackgroundJobFailures = <Data>({
  queue,
  streamKey,
  referenceId,
  alert,
}: DeadLetterOptions<Data>) => {
  const record = async (jobId: string) => {
    const job = await queue.getJob(jobId);
    if (!job || (await job.getState()) !== "failed") return;
    const failedAt = job.finishedOn ?? job.timestamp;
    const failure: BackgroundFailure = {
      queue: queue.name,
      jobId,
      referenceId: referenceId(job.data),
      category:
        job.failedReason === BACKGROUND_JOBS.PERMANENT_FAILURE
          ? BackgroundFailureCategory.PERMANENT
          : BackgroundFailureCategory.RETRY_EXHAUSTED,
      attempts: job.attemptsMade,
      failedAt: new Date(failedAt).toISOString(),
    };
    const fingerprint = createHash("sha256")
      .update(queue.qualifiedName + ":" + jobId + ":" + failedAt)
      .digest("hex");
    const client = await queue.getBackend().client;
    const command = "recordBackgroundDeadLetter";
    client.defineCommand(command, { numberOfKeys: 2, lua: DEAD_LETTER_SCRIPT });
    const inserted = await client.runCommand(command, [
      streamKey,
      streamKey + ":recorded:" + fingerprint,
      BACKGROUND_JOBS.FAILED_RETENTION_SECONDS,
      BACKGROUND_JOBS.DEAD_LETTER_MAX_LENGTH,
      JSON.stringify(failure),
    ]);
    if (Number(inserted) === 1) alert(failure);
  };

  let lastScan = 0;
  const recover = async () => {
    const scanStarted = Date.now();
    const cutoff = lastScan - BACKGROUND_JOBS.SCAN_OVERLAP_MS;
    for (let start = 0; ; start += BACKGROUND_JOBS.SCAN_BATCH_SIZE) {
      const jobs = await queue.getFailed(
        start,
        start + BACKGROUND_JOBS.SCAN_BATCH_SIZE - 1,
      );
      for (const job of jobs) {
        if ((job.finishedOn ?? job.timestamp) < cutoff) {
          lastScan = scanStarted;
          return;
        }
        if (job.id) await record(job.id);
      }
      if (jobs.length < BACKGROUND_JOBS.SCAN_BATCH_SIZE) break;
    }
    lastScan = scanStarted;
  };

  return { record, recover };
};

export const enqueueOrRetryBackgroundJob = async <Data>(
  queue: Queue<Data>,
  jobId: string,
  enqueue: () => Promise<unknown>,
) => {
  const existing = await queue.getJob(jobId);
  if (existing) {
    if ((await existing.getState()) === "failed")
      await existing.retry("failed", {
        resetAttemptsMade: true,
        resetAttemptsStarted: true,
      });
    return;
  }
  await enqueue();
};
