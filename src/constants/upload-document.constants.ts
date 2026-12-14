export const DOCUMENT_ERRORS = {
  POLICY_REMOVED: {
    code: "POLICY_REMOVED",
    message: "This policy was removed from the active list",
  },
  POLICY_DELETE_BLOCKED: {
    code: "POLICY_DELETE_BLOCKED",
    message:
      "Retire an approved policy and wait for active processing to finish before deleting it",
  },
  DOCUMENT_NOT_FOUND: {
    code: "DOCUMENT_NOT_FOUND",
    message: "Document not found",
  },
  APPLICATION_NOT_FOUND: {
    code: "APPLICATION_NOT_FOUND",
    message: "Loan application not found",
  },
  REQUEST_KEY_CONFLICT: {
    code: "REQUEST_KEY_CONFLICT",
    message: "This request key was used for different document details",
  },
  POLICY_VERSION_EXISTS: {
    code: "POLICY_VERSION_EXISTS",
    message: "This policy version already has an original or pending upload",
  },
  DOCUMENT_CAPACITY: {
    code: "DOCUMENT_CAPACITY",
    message: "Organization document capacity reached",
  },
  DOCUMENT_DUPLICATE: {
    code: "DOCUMENT_DUPLICATE",
    message:
      "This document is already attached in this policy version or loan application",
  },
  FORBIDDEN: { code: "FORBIDDEN", message: "You cannot upload this document" },
  UPLOAD_INITIALIZATION_FAILED: {
    code: "UPLOAD_INITIALIZATION_FAILED",
    message: "Unable to initialize the document upload",
  },
  STORAGE_NOT_CONFIGURED: {
    code: "STORAGE_NOT_CONFIGURED",
    message: "AWS S3 is not configured",
  },
  UPLOAD_KIND_DISABLED: {
    code: "UPLOAD_KIND_DISABLED",
    message: "Only policy uploads are connected in this phase",
  },
  STORAGE_UNAVAILABLE: {
    code: "STORAGE_UNAVAILABLE",
    message: "Document storage is temporarily unavailable",
  },
  STORAGE_MISMATCH: {
    code: "STORAGE_MISMATCH",
    message: "Document storage configuration does not match",
  },
  UPLOAD_NOT_FOUND: {
    code: "UPLOAD_NOT_FOUND",
    message:
      "The uploaded object is not available; upload the file before completing",
  },
  UPLOAD_METADATA_MISMATCH: {
    code: "UPLOAD_METADATA_MISMATCH",
    message: "The uploaded object does not match the reserved document",
  },
  DOCUMENT_NOT_STORED: {
    code: "DOCUMENT_NOT_STORED",
    message: "Finish uploading the document first",
  },
} as const;
