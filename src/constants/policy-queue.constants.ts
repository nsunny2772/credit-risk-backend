export const POLICY_QUEUE = {
  PREFIX: "credit_risk",
  NAME: "policy-processing",
  INSPECT_JOB: "inspect-policy",
  ATTEMPTS: 3,
  PUBLISH_TIMEOUT_MS: 6000,
  RETRY_DELAY_MS: 5000,
  RECOVERY_INTERVAL_MS: 15000,
  STALE_AFTER_MS: 10 * 60 * 1000,
  INSPECTION_TIMEOUT_MS: 5 * 60 * 1000,
  PROGRESS_INTERVAL_MS: 1000,
  INSPECTION_PROGRESS_MAX: 20,
} as const;

export const POLICY_PROCESSING_ERRORS = {
  INVALID_PDF: "The PDF could not be opened or inspected.",
  PASSWORD_PROTECTED: "Password-protected PDFs are not supported.",
  EMPTY_PDF: "The PDF contains no pages.",
  SOURCE_UNAVAILABLE: "The source PDF could not be read or verified.",
  PROCESSING_FAILED: "Policy inspection failed.",
  INSPECTION_TIMEOUT: "PDF inspection exceeded its time limit.",
} as const;
