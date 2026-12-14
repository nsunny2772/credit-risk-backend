export enum ParserName {
  AWS_TEXTRACT = "AWS_TEXTRACT",
}
export enum PolicyElementType {
  TITLE = "TITLE",
  SECTION_HEADER = "SECTION_HEADER",
  TEXT = "TEXT",
  LIST = "LIST",
  TABLE = "TABLE",
  HEADER = "HEADER",
  FOOTER = "FOOTER",
  PAGE_NUMBER = "PAGE_NUMBER",
  FIGURE = "FIGURE",
}
export enum TextractStatus {
  REQUESTED = "REQUESTED",
  IN_PROGRESS = "IN_PROGRESS",
  SUCCEEDED = "SUCCEEDED",
  PARTIAL_SUCCESS = "PARTIAL_SUCCESS",
  FAILED = "FAILED",
}
export enum ExtractionWarningCode {
  EMPTY_DOCUMENT = "EMPTY_DOCUMENT",
  EMPTY_PAGE = "EMPTY_PAGE",
  MISSING_PROVENANCE = "MISSING_PROVENANCE",
  INVALID_READING_ORDER = "INVALID_READING_ORDER",
  INVALID_TABLE = "INVALID_TABLE",
  UNREADABLE_TEXT = "UNREADABLE_TEXT",
  UNCERTAIN_THRESHOLD = "UNCERTAIN_THRESHOLD",
  DUPLICATED_PAGE = "DUPLICATED_PAGE",
  REPEATED_CONTENT = "REPEATED_CONTENT",
  LOW_CONFIDENCE = "LOW_CONFIDENCE",
  CONFIDENCE_UNAVAILABLE = "CONFIDENCE_UNAVAILABLE",
  PARTIAL_EXTRACTION = "PARTIAL_EXTRACTION",
  CRITICAL_CONTENT_CHANGED = "CRITICAL_CONTENT_CHANGED",
  SPARSE_CONTENT = "SPARSE_CONTENT",
  MISSING_LAYOUT = "MISSING_LAYOUT",
  BROKEN_RELATIONSHIP = "BROKEN_RELATIONSHIP",
  DUPLICATE_BLOCK = "DUPLICATE_BLOCK",
}
export const EXTRACTION_PIPELINE_VERSION = "policy-textract-v1";
export const TEXTRACT_FEATURES = ["LAYOUT", "TABLES"] as const;
export const MAX_EXTRACTION_BYTES = 64 * 1024 * 1024;
export const MAX_NORMALIZED_BYTES = 32 * 1024 * 1024;
export const MAX_WARNINGS = 2000;
export const EXTRACTION_ERRORS = {
  NOT_CONFIGURED: {
    code: "TEXTRACT_PERMANENT",
    message:
      "Textract processing is not enabled or AWS document storage is not configured",
  },
  AWS_RETRYABLE: {
    code: "TEXTRACT_UNAVAILABLE",
    message: "Document analysis is temporarily unavailable",
  },
  AWS_PERMANENT: {
    code: "TEXTRACT_PERMANENT",
    message:
      "Document analysis cannot proceed; verify the document, AWS permissions and configuration",
  },
  ANALYSIS_LIMIT: {
    code: "TEXTRACT_PERMANENT",
    message:
      "Document analysis reached its configured time, call or result limit; operator review is required",
  },
  EXTRACTION_NOT_READY: {
    code: "EXTRACTION_NOT_READY",
    message: "A structured extraction is not available yet",
  },
  EXTRACTION_INTEGRITY: {
    code: "EXTRACTION_STORAGE_UNAVAILABLE",
    message: "The extraction artifact could not be verified",
  },
  ATTEMPT_EXPIRED: {
    code: "PROCESSING_ATTEMPT_EXPIRED",
    message: "This processing attempt is no longer current",
  },
} as const;
