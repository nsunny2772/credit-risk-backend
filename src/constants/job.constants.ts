export enum JobType {
  ASSESS_LOAN_APPLICATION = "ASSESS_LOAN_APPLICATION",
  PROCESS_BORROWER_DOCUMENT = "PROCESS_BORROWER_DOCUMENT",
  EMBED_POLICY_CHUNKS = "EMBED_POLICY_CHUNKS",
  CHUNK_POLICY_DOCUMENT = "CHUNK_POLICY_DOCUMENT",
  PROCESS_POLICY_DOCUMENT = "PROCESS_POLICY_DOCUMENT",
}
export enum ProcessingStatus {
  UPLOADED = "UPLOADED",
  QUEUED = "QUEUED",
  PROCESSING = "PROCESSING",
  PROCESSED = "PROCESSED",
  TEXTRACT_PROCESSING = "TEXTRACT_PROCESSING",
  NORMALIZING = "NORMALIZING",
  VALIDATING = "VALIDATING",
  PARSED = "PARSED",
  CHUNKING = "CHUNKING",
  CHUNKED = "CHUNKED",
  REVIEW_REQUIRED = "REVIEW_REQUIRED",
  FAILED = "FAILED",
}
export enum JobErrorCategory {
  INVALID_PAYLOAD = "INVALID_PAYLOAD",
  INVALID_DOCUMENT = "INVALID_DOCUMENT",
  STORAGE_UNAVAILABLE = "STORAGE_UNAVAILABLE",
  TEXTRACT_UNAVAILABLE = "TEXTRACT_UNAVAILABLE",
  TEXTRACT_PERMANENT = "TEXTRACT_PERMANENT",
  EXTRACTION_STORAGE_UNAVAILABLE = "EXTRACTION_STORAGE_UNAVAILABLE",
  INFRASTRUCTURE_UNAVAILABLE = "INFRASTRUCTURE_UNAVAILABLE",
}
export const JOB_ERRORS = {
  DOCUMENT_BYTES_MISMATCH: {
    code: "INVALID_DOCUMENT",
    message: "Document bytes do not match the uploaded original",
  },
  QUEUE_NOT_CONFIGURED: {
    code: "QUEUE_NOT_CONFIGURED",
    message:
      "Background processing is not configured; retry upload completion after setup",
  },
  QUEUE_UNAVAILABLE: {
    code: "QUEUE_UNAVAILABLE",
    message:
      "The upload is saved but processing could not be queued; retry completion shortly",
  },
  INVALID_DOCUMENT: {
    code: "INVALID_DOCUMENT",
    message: "Document is not eligible for this processing job",
  },
  INVALID_PAYLOAD: {
    code: "INVALID_PAYLOAD",
    message: "Invalid background job payload",
  },
} as const;

export const FINAL_EXTRACTION_STATUSES = [
  ProcessingStatus.PARSED,
  ProcessingStatus.REVIEW_REQUIRED,
] as const;
