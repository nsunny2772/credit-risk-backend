import type { CheckStatus } from "@models/assessment.model";
import type { Borrower } from "@models/borrower.model";
import type { EvidenceRequest } from "@models/evidence-request.model";

export interface PortfolioBorrower extends Borrower {
  overduePaise: string;
  daysOverdue: number;
  missingStatementMonths: number;
  openCaseCount: number;
  openRequestCount: number;
  lastAssessmentId: string | null;
  lastAssessmentStatus: CheckStatus | null;
}

export interface ReviewQueue {
  cases: {
    id: string;
    borrowerId: string;
    borrowerName: string;
    title: string;
    status: "open" | "closed";
    createdAt: string;
    openRequestCount: number;
    unallocatedTransferCount: number;
  }[];
  requests: (EvidenceRequest & {
    borrowerId: string;
    accountId: string;
    period: string;
    documentCount: number;
  })[];
}

export interface ActivityEvent {
  id: string;
  kind: string;
  occurredAt: string;
  caseId: string;
  borrowerId: string;
  recordId: string;
  detail: Record<string, unknown>;
}
