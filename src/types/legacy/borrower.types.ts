export interface Borrower {
  id: string;
  name: string;
  assessmentDate: string;
  synthetic: boolean;
}

export interface Account {
  id: string;
  label: string;
  maskedNumber: string;
  currency: "INR";
}

export interface Loan {
  id: string;
  product: "business_term_loan";
  principalPaise: string;
  openedOn: string;
  scope: {
    lenderType: "commercial_bank";
    agricultural: boolean;
    restructured: boolean;
    governmentGuaranteed: boolean;
  };
}

export interface Instalment {
  id: string;
  loanId: string;
  dueOn: string;
  principalPaise: string;
  interestPaise: string;
  sourceRef: string;
}

export interface Repayment {
  id: string;
  instalmentId: string;
  amountPaise: string;
  postedOn: string;
  verifiedAt: string;
  sourceRef: string;
}

export interface Transfer {
  id: string;
  accountId: string;
  amountPaise: string;
  receivedOn: string;
  reference: string;
  status: "unallocated";
  sourceRef: string;
}

export interface StatementPeriod {
  id: string;
  accountId: string;
  period: string;
  status: "missing" | "pending_verification" | "verified";
  sourceRef: string | null;
  verifiedAt: string | null;
}

export interface StatementTransaction {
  id: string;
  statementId: string;
  bookedOn: string;
  amountPaise: string;
  description: string;
  sourceRef: string;
}

export interface Evidence {
  accounts: Account[];
  loans: Loan[];
  instalments: Instalment[];
  repayments: Repayment[];
  transfers: Transfer[];
  statements: StatementPeriod[];
  transactions: StatementTransaction[];
}

export interface Assessment {
  id: string;
  assessedAt: string;
  policyVersionId: string;
  inputs: Record<string, unknown>;
  results: Record<string, unknown>;
  evidenceRefs: string[];
}

export interface Investigation {
  id: string;
  agent: "repayment" | "cash_flow";
  status: "running" | "completed" | "failed";
  findings: {
    summary: string;
    evidenceRefs: string[];
    openQuestions: string[];
  }[];
  startedAt: string;
  completedAt: string | null;
}

export interface ReviewCase {
  id: string;
  borrowerId: string;
  status: "open" | "closed";
  title: string;
  createdAt: string;
}

export interface BorrowerWorkspace {
  borrower: Borrower;
  reviewCase: ReviewCase;
  summary: {
    overduePaise: string;
    daysOverdue: number;
    missingStatementMonths: number;
  };
  evidence: Evidence;
  assessments: Assessment[];
  investigations: Investigation[];
  axisCheck: "not_configured";
}

export interface Policy {
  id: string;
  issuer: string;
  title: string;
  version: string;
  sourceUrl: string;
  retrievedOn: string;
  effectiveFrom: string | null;
  assessmentDate: string | null;
  clauseRef: string;
  passage: string;
  scope: string;
  configurationStatus: "source_verified" | "not_configured";
  contentSha256: string;
}
