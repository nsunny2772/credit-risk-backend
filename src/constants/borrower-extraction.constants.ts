export enum BorrowerExtractionStatus {
  PENDING = "PENDING",
  PROCESSING = "PROCESSING",
  REVIEW_REQUIRED = "REVIEW_REQUIRED",
  FAILED = "FAILED",
}
export const BORROWER_PIPELINE = "bank-statement-layout-v1";
export const BORROWER_EXTRACTION_ERRORS = {
  INELIGIBLE: {
    code: "BORROWER_DOCUMENT_INELIGIBLE",
    message:
      "Only stored PDF bank statements are supported by this extraction version",
  },
  NOT_FOUND: {
    code: "BORROWER_EXTRACTION_NOT_FOUND",
    message: "Borrower extraction is not available",
  },
  INTEGRITY: {
    code: "BORROWER_EXTRACTION_INTEGRITY",
    message: "Borrower extraction source or saved artifacts failed validation",
  },
  LIMIT: {
    code: "BORROWER_EXTRACTION_LIMIT",
    message: "Borrower extraction exceeded its configured processing limit",
  },
} as const;
