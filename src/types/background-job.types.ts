import type { BackgroundFailureCategory } from "@constants/background-job.constants";

export interface BackgroundFailure {
  queue: string;
  jobId: string;
  referenceId: string;
  category: BackgroundFailureCategory;
  attempts: number;
  failedAt: string;
}

export interface DeadLetterOptions<Data> {
  queue: import("bullmq").Queue<Data>;
  streamKey: string;
  referenceId: (data: Data) => string;
  alert: (failure: BackgroundFailure) => void;
}
