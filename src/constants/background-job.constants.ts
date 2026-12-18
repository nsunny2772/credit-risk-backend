export enum BackgroundFailureCategory {
  PERMANENT = "permanent",
  RETRY_EXHAUSTED = "retry_exhausted",
}

export const BACKGROUND_JOBS = {
  FAILED_RETENTION_SECONDS: 7 * 24 * 60 * 60,
  FAILED_RETENTION_COUNT: 10000,
  DEAD_LETTER_MAX_LENGTH: 10000,
  SCAN_OVERLAP_MS: 60 * 1000,
  SCAN_BATCH_SIZE: 100,
  PERMANENT_FAILURE: "background_job_permanent_failure",
} as const;
