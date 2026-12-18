import type { CheckStatus } from "@src/types/legacy/assessment.types";
import type { Borrower } from "@src/types/legacy/borrower.types";
import type { EvidenceRequest } from "@src/types/legacy/evidence-request.types";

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
