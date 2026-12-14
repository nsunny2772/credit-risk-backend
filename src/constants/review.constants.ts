export enum ReviewAction {
  NOTE = "note",
  SUBMIT = "submit",
  REQUEST_EVIDENCE = "request_evidence",
  APPROVE = "approve",
  REJECT = "reject",
}
export enum ReviewState {
  OPEN = "open",
  SUBMITTED = "submitted",
  NEEDS_EVIDENCE = "needs_evidence",
  APPROVED = "approved",
  REJECTED = "rejected",
}
