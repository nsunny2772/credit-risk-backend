import type { BorrowerWorkspace } from "@src/types/legacy/borrower.types";
import type createPolicyRepository from "@repositories/policy.repository";
import { AppError } from "@utils/app-error";

export interface CaseEvidenceContext {
  caseId: string;
  authorize: (caseId: string) => Promise<boolean>;
  loadWorkspace: (caseId: string) => Promise<BorrowerWorkspace>;
  policies: ReturnType<typeof createPolicyRepository>;
}

const createCaseEvidenceService = async (context: CaseEvidenceContext) => {
  const caseId = context.caseId;
  const authorize = async () => {
    if (!(await context.authorize(caseId)))
      throw new AppError(403, "CASE_ACCESS_DENIED", "Case access denied");
  };

  await authorize();
  const workspace = structuredClone(await context.loadWorkspace(caseId));
  if (workspace.reviewCase.id !== caseId)
    throw new AppError(403, "CASE_ACCESS_DENIED", "Case access denied");
  const { evidence } = workspace;

  const requireRecord = (records: { id: string }[], id?: string) => {
    if (id && !records.some((record) => record.id === id))
      throw new AppError(
        404,
        "RECORD_NOT_FOUND",
        "Record not found in this case",
      );
  };

  const schedule = async (loanId?: string) => {
    await authorize();
    requireRecord(evidence.loans, loanId);
    return evidence.instalments.filter(
      (row) => !loanId || row.loanId === loanId,
    );
  };

  const repayments = async (instalmentId?: string) => {
    await authorize();
    requireRecord(evidence.instalments, instalmentId);
    return evidence.repayments.filter(
      (row) => !instalmentId || row.instalmentId === instalmentId,
    );
  };

  const transfers = async (accountId?: string) => {
    await authorize();
    requireRecord(evidence.accounts, accountId);
    return evidence.transfers.filter(
      (row) =>
        row.status === "unallocated" &&
        (!accountId || row.accountId === accountId),
    );
  };

  const coverage = async (accountId?: string) => {
    await authorize();
    requireRecord(evidence.accounts, accountId);
    return evidence.statements.filter(
      (row) => !accountId || row.accountId === accountId,
    );
  };

  const activity = async (accountId?: string) => {
    await authorize();
    requireRecord(evidence.accounts, accountId);
    const statements = evidence.statements.filter(
      (row) =>
        row.status === "verified" &&
        (!accountId || row.accountId === accountId),
    );
    const ids = new Set(statements.map((row) => row.id));
    return {
      statements,
      transactions: evidence.transactions.filter((row) =>
        ids.has(row.statementId),
      ),
    };
  };

  const searchPolicy = async (query: string) => {
    await authorize();
    return context.policies.search(query);
  };

  const policyClause = async (id: string, version: string) => {
    await authorize();
    const policy = await context.policies.exact(id, version);
    if (!policy)
      throw new AppError(404, "POLICY_NOT_FOUND", "Policy version not found");
    return policy;
  };

  const assessmentDate = workspace.borrower.assessmentDate;

  return {
    caseId,
    assessmentDate,
    schedule,
    repayments,
    transfers,
    coverage,
    activity,
    searchPolicy,
    policyClause,
  };
};

export type CaseEvidenceService = Awaited<
  ReturnType<typeof createCaseEvidenceService>
>;

export default createCaseEvidenceService;
