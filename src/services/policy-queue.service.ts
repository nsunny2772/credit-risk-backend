import { Queue } from "bullmq";

import { BACKGROUND_JOBS } from "@constants/background-job.constants";
import { enqueueOrRetryBackgroundJob } from "@services/background-job-failures.service";
import { POLICY_QUEUE } from "@constants/policy-queue.constants";
import type { PolicyInspectionJob } from "@src/types/policy-queue.types";

let publisher: Queue<PolicyInspectionJob> | undefined;

export const createPolicyQueue = (redisUrl: string) => {
  const url = new URL(redisUrl);
  if (!["redis:", "rediss:"].includes(url.protocol) || !url.hostname)
    throw new Error("Invalid Redis configuration");
  const database = url.pathname.slice(1);
  if (database && !/^\d+$/.test(database))
    throw new Error("Invalid Redis configuration");
  const connection = {
    host: url.hostname,
    port: Number(url.port || 6379),
    username: url.username ? decodeURIComponent(url.username) : undefined,
    password: url.password ? decodeURIComponent(url.password) : undefined,
    db: database ? Number(database) : 0,
    ...(url.protocol === "rediss:" ? { tls: {} } : {}),
    maxRetriesPerRequest: 1,
    connectTimeout: 5000,
  };
  const queue = new Queue<PolicyInspectionJob>(POLICY_QUEUE.NAME, {
    prefix: POLICY_QUEUE.PREFIX,
    connection,
    defaultJobOptions: {
      attempts: POLICY_QUEUE.ATTEMPTS,
      backoff: { type: "exponential", delay: POLICY_QUEUE.RETRY_DELAY_MS },
      removeOnComplete: true,
      removeOnFail: {
        age: BACKGROUND_JOBS.FAILED_RETENTION_SECONDS,
        count: BACKGROUND_JOBS.FAILED_RETENTION_COUNT,
      },
    },
  });
  queue.on("error", () => undefined);
  return { queue, connection };
};

export const enqueuePolicyInspection = async (
  redisUrl: string,
  documentId: string,
) => {
  if (!redisUrl) return false;
  try {
    publisher ??= createPolicyQueue(redisUrl).queue;
    let timeout: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        enqueueOrRetryBackgroundJob(publisher, documentId, () =>
          publisher!.add(
            POLICY_QUEUE.INSPECT_JOB,
            { documentId },
            { jobId: documentId },
          ),
        ),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(
            () => reject(new Error("Queue publish timed out")),
            POLICY_QUEUE.PUBLISH_TIMEOUT_MS,
          );
          timeout.unref();
        }),
      ]);
      return true;
    } finally {
      if (timeout) clearTimeout(timeout);
    }
  } catch {
    return false;
  }
};

export const closePolicyQueue = async () => {
  if (publisher) await publisher.close();
  publisher = undefined;
};
