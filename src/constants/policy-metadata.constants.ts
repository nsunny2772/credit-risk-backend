export enum MetadataStatus {
  PENDING = "PENDING",
  PROCESSING = "PROCESSING",
  REVIEW_REQUIRED = "REVIEW_REQUIRED",
  READY = "READY",
  FAILED = "FAILED",
}
export enum MetadataMethod {
  DETERMINISTIC = "DETERMINISTIC",
  LLM = "LLM",
}
export const POLICY_METADATA_VERSION = "policy-metadata-v1";
export const METADATA_FIELDS = [
  "title",
  "policyReference",
  "version",
  "loanProduct",
  "effectiveFrom",
  "effectiveUntil",
  "supersedesPolicyReference",
  "supersedesVersion",
  "approvalDate",
  "issuingDepartment",
  "reviewDate",
] as const;
export const REQUIRED_METADATA_FIELDS = [
  "title",
  "policyReference",
  "version",
  "loanProduct",
  "effectiveFrom",
] as const;
export const METADATA_ERRORS = {
  NOT_READY: {
    code: "METADATA_NOT_READY",
    message: "Saved policy extraction is required before metadata processing",
  },
  CONFLICT: {
    code: "METADATA_CONFLICT",
    message:
      "Metadata changed or this policy reference and version already exists; refresh and resolve the conflict",
  },
  INVALID: {
    code: "INVALID_METADATA",
    message:
      "Provide valid corrections, source confirmation and a review reason",
  },
  PROVIDER: {
    code: "METADATA_PROVIDER_UNAVAILABLE",
    message:
      "Metadata model output was unavailable or invalid; extracted values require review",
  },
} as const;

export const METADATA_ATTEMPT_LEASE_MS = 5 * 60 * 1000;
export const METADATA_CONFIDENCE_CAPS = {
  LABEL: 0.99,
  TITLE: 0.97,
  MODEL_LABEL: 0.98,
  MODEL_UNLABELLED: 0.9,
} as const;
