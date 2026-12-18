import type {
  Borrower,
  Evidence,
  Policy,
} from "@src/types/legacy/borrower.types";

export type CheckStatus =
  "criterion_met" | "criterion_not_met" | "out_of_scope" | "not_configured";

export interface CalculationRow {
  instalmentId: string;
  loanId: string;
  dueOn: string;
  scheduledPaise: string;
  paidPaise: string;
  remainingPaise: string;
  daysOverdue: number;
  repaymentIds: string[];
  evidenceRefs: string[];
}

export interface LoanCheck {
  loanId: string;
  status: CheckStatus;
  reason: string;
  overduePaise: string;
  daysOverdue: number;
  rows: CalculationRow[];
}

export interface CashFlowObservation {
  statementId: string;
  inflowChangePercent: string | null;
  accountId: string;
  period: string;
  status: "verified" | "missing" | "pending_verification";
  inflowPaise: string | null;
  outflowPaise: string | null;
  evidenceRefs: string[];
}

export interface AssessmentInputs {
  evidenceRecordedAt?: string;
  assessmentDate: string;
  borrower: Borrower;
  evidence: Evidence;
  policy: Policy;
}

export interface AssessmentResult {
  engineVersion: "term-loan-overdue-v1";
  status: CheckStatus;
  policyVersionId: string;
  assessmentDate: string;
  thresholdDays: 90;
  comparison: ">";
  overduePaise: string;
  daysOverdue: number;
  loans: LoanCheck[];
  axisCheck: "not_configured";
  observations: CashFlowObservation[];
  limitation: string;
}

export interface SavedAssessment {
  id: string;
  caseId: string;
  assessedAt: string;
  policyVersionId: string;
  inputs: AssessmentInputs;
  results: AssessmentResult;
  evidenceRefs: string[];
}
