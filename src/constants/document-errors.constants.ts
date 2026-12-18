export const DOCUMENT_ERRORS = {
  INVALID_UPLOAD_METADATA: {
    code: "INVALID_UPLOAD_METADATA",
    message: "A PDF filename, size and SHA-256 checksum are required",
  },
  INVALID_DOCUMENT_ID: {
    code: "INVALID_DOCUMENT_ID",
    message: "Invalid document ID",
  },
  DOCUMENT_NOT_FOUND: {
    code: "DOCUMENT_NOT_FOUND",
    message: "Document not found",
  },
  DOCUMENT_NOT_RETRYABLE: {
    code: "DOCUMENT_NOT_RETRYABLE",
    message:
      "Only failed inspection, extraction or assembly stages can be retried",
  },
  UPLOAD_NOT_READY: {
    code: "UPLOAD_NOT_READY",
    message: "The uploaded file could not be verified",
  },
  UPLOAD_URL_FAILED: {
    code: "UPLOAD_URL_FAILED",
    message: "Unable to create the upload URL",
  },
  UNSUPPORTED_DOCUMENT_TYPE: {
    code: "UNSUPPORTED_DOCUMENT_TYPE",
    message: "Unsupported document type",
  },
  STORAGE_NOT_CONFIGURED: {
    code: "STORAGE_NOT_CONFIGURED",
    message: "Policy storage is not configured",
  },
  STORAGE_UPLOAD_FAILED: {
    code: "STORAGE_UPLOAD_FAILED",
    message: "Unable to upload the policy document",
  },
  DATABASE_NOT_CONFIGURED: {
    code: "DATABASE_NOT_CONFIGURED",
    message: "Document storage is not configured",
  },
  DATABASE_UNAVAILABLE: {
    code: "DATABASE_UNAVAILABLE",
    message: "Database transaction is unavailable",
  },
  INVALID_METADATA: {
    code: "INVALID_METADATA",
    message: "A valid title and PDF filename are required",
  },
  INVALID_PDF: {
    code: "INVALID_PDF",
    message: "A valid PDF file is required",
  },
} as const;
