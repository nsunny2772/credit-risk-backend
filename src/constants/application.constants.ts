export enum ApplicationStatus {
  DRAFT = "draft",
  AWAITING_EVIDENCE = "awaiting_evidence",
  READY_FOR_REVIEW = "ready_for_review",
  APPROVED = "approved",
  REJECTED = "rejected",
}

export const APPLICATION_TRANSITIONS: Readonly<
  Record<string, readonly ApplicationStatus[]>
> = {
  [ApplicationStatus.DRAFT]: [ApplicationStatus.AWAITING_EVIDENCE],
  [ApplicationStatus.AWAITING_EVIDENCE]: [
    ApplicationStatus.DRAFT,
    ApplicationStatus.READY_FOR_REVIEW,
  ],
  [ApplicationStatus.READY_FOR_REVIEW]: [ApplicationStatus.AWAITING_EVIDENCE],
};

export const APPLICATION_LIFECYCLE_ERRORS = {
  INVALID: {
    code: "INVALID_APPLICATION_TRANSITION",
    message: "This application transition is not allowed",
  },
  CONFLICT: {
    code: "APPLICATION_REVISION_CONFLICT",
    message: "The application changed; reload before submitting",
  },
  EVIDENCE_REQUIRED: {
    code: "APPLICATION_EVIDENCE_REQUIRED",
    message:
      "At least one stored borrower document is required for review; storage does not imply verified financial evidence",
  },
} as const;

export const APPLICATION_ERRORS = {
  APPLICATION_NOT_FOUND: {
    code: "APPLICATION_NOT_FOUND",
    message: "Loan application not found",
  },
  REQUEST_KEY_CONFLICT: {
    code: "REQUEST_KEY_CONFLICT",
    message: "This request key was already used for different loan details",
  },
} as const;
