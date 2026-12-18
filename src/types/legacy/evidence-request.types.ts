export interface EvidenceRequest {
  id: string;
  caseId: string;
  statementId: string;
  status: "open" | "fulfilled";
  createdAt: string;
  fulfilledAt: string | null;
}
