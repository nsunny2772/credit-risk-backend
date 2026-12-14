export enum PolicyStatus {
  DRAFT = "draft",
  CORRECTION_REQUESTED = "correction_requested",
  APPROVED = "approved",
  REJECTED = "rejected",
  RETIRED = "retired",
}
export enum PolicyAction {
  APPROVE = "approve",
  REQUEST_CORRECTION = "request_correction",
  REJECT = "reject",
  RETIRE = "retire",
}
export const POLICY_GOVERNANCE_ERRORS = {
  CONFLICT: {
    code: "POLICY_TRANSITION_CONFLICT",
    message:
      "This policy changed or the requested action is not valid for its current state",
  },
  OVERLAP: {
    code: "POLICY_PERIOD_CONFLICT",
    message:
      "This policy version conflicts with an approved version of the same policy and loan product",
  },
  REVIEW: {
    code: "POLICY_REVIEW_REQUIRED",
    message:
      "Resolve metadata and extraction issues and complete indexing before approval",
  },
} as const;
