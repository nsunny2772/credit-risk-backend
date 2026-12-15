export enum DocumentProgressStage {
  UPLOADED = "UPLOADED",
  QUEUED = "QUEUED",
  TEXTRACT_SUBMITTED = "TEXTRACT_SUBMITTED",
  TEXTRACT_PROCESSING = "TEXTRACT_PROCESSING",
  TEXTRACT_COMPLETED = "TEXTRACT_COMPLETED",
  NORMALIZATION_PROCESSING = "NORMALIZATION_PROCESSING",
  NORMALIZATION_COMPLETED = "NORMALIZATION_COMPLETED",
  QUALITY_VALIDATION = "QUALITY_VALIDATION",
  METADATA_EXTRACTION = "METADATA_EXTRACTION",
  CHUNKING = "CHUNKING",
  COMPLETED = "COMPLETED",
}

export enum DocumentStageStatus {
  PENDING = "PENDING",
  PROCESSING = "PROCESSING",
  COMPLETED = "COMPLETED",
  FAILED = "FAILED",
  SKIPPED = "SKIPPED",
  REVIEW_REQUIRED = "REVIEW_REQUIRED",
}

export enum DocumentOverallStatus {
  UPLOADED = "UPLOADED",
  QUEUED = "QUEUED",
  PROCESSING = "PROCESSING",
  COMPLETED = "COMPLETED",
  FAILED = "FAILED",
  REVIEW_REQUIRED = "REVIEW_REQUIRED",
}

export enum DocumentProgressEventName {
  PROGRESS = "document.progress",
  COMPLETED = "document.completed",
  FAILED = "document.failed",
  REVIEW_REQUIRED = "document.review_required",
}

export const DOCUMENT_PROGRESS_STAGES = [
  DocumentProgressStage.UPLOADED,
  DocumentProgressStage.QUEUED,
  DocumentProgressStage.TEXTRACT_SUBMITTED,
  DocumentProgressStage.TEXTRACT_PROCESSING,
  DocumentProgressStage.TEXTRACT_COMPLETED,
  DocumentProgressStage.NORMALIZATION_PROCESSING,
  DocumentProgressStage.NORMALIZATION_COMPLETED,
  DocumentProgressStage.QUALITY_VALIDATION,
  DocumentProgressStage.METADATA_EXTRACTION,
  DocumentProgressStage.CHUNKING,
  DocumentProgressStage.COMPLETED,
] as const;

export const DOCUMENT_PROGRESS_TERMINAL_STAGE_STATUSES = [
  DocumentStageStatus.COMPLETED,
  DocumentStageStatus.FAILED,
  DocumentStageStatus.REVIEW_REQUIRED,
  DocumentStageStatus.SKIPPED,
] as const;

export const DOCUMENT_PROGRESS_STAGE_LABELS: Record<
  DocumentProgressStage,
  string
> = {
  [DocumentProgressStage.UPLOADED]: "Uploaded",
  [DocumentProgressStage.QUEUED]: "Added to processing queue",
  [DocumentProgressStage.TEXTRACT_SUBMITTED]: "Textract extraction submitted",
  [DocumentProgressStage.TEXTRACT_PROCESSING]:
    "Textract extraction in progress",
  [DocumentProgressStage.TEXTRACT_COMPLETED]: "Textract extraction completed",
  [DocumentProgressStage.NORMALIZATION_PROCESSING]:
    "Normalizing extracted content",
  [DocumentProgressStage.NORMALIZATION_COMPLETED]: "Normalization completed",
  [DocumentProgressStage.QUALITY_VALIDATION]: "Quality validation",
  [DocumentProgressStage.METADATA_EXTRACTION]: "Extracting policy metadata",
  [DocumentProgressStage.CHUNKING]: "Structure-aware chunking",
  [DocumentProgressStage.COMPLETED]: "Processing completed",
};

export const DOCUMENT_PROGRESS_FAILURE_MESSAGES: Record<string, string> = {
  INVALID_PAYLOAD: "The processing job could not be validated",
  INVALID_DOCUMENT: "The document is not eligible for processing",
  STORAGE_UNAVAILABLE: "Document storage is temporarily unavailable",
  TEXTRACT_UNAVAILABLE: "Document extraction is temporarily unavailable",
  TEXTRACT_PERMANENT: "Document extraction could not be completed",
  EXTRACTION_STORAGE_UNAVAILABLE:
    "Extracted content could not be stored safely",
  INFRASTRUCTURE_UNAVAILABLE:
    "Background processing is temporarily unavailable",
  METADATA_FAILED: "Policy metadata extraction did not complete",
  CHUNKING_FAILED: "Structure-aware chunking did not complete",
  PROCESSING_FAILED: "Document processing did not complete",
};

export const DOCUMENT_PROGRESS_EVENT_ERRORS = {
  NOT_POLICY: {
    code: "DOCUMENT_PROGRESS_UNAVAILABLE",
    message: "Processing progress is available for policy documents only",
  },
  EVENTS_UNAVAILABLE: {
    code: "DOCUMENT_EVENTS_UNAVAILABLE",
    message: "Live processing updates are not configured",
  },
} as const;

export const SSE_HEARTBEAT_INTERVAL_MS = 15000;
export const SSE_RETRY_INTERVAL_MS = 5000;
