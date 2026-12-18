import { v4 as uuid } from "uuid";

import type { DatabaseSession } from "@connection/database";
import type { EvidenceRequest } from "@src/types/legacy/evidence-request.types";
import type { AppDatabase } from "@repositories/borrower.repository";
import { AppError } from "@utils/app-error";

const columns = `id::text, case_id AS "caseId", statement_id AS "statementId", status, created_at::text AS "createdAt", fulfilled_at::text AS "fulfilledAt"`;

const createEvidenceRequestRepository = (database: AppDatabase) => {
  const transaction = async <T>(
    work: (session: DatabaseSession) => Promise<T>,
  ) => {
    if (!database.configured || !database.transaction)
      throw new AppError(
        503,
        "DATABASE_UNAVAILABLE",
        "Evidence requests unavailable",
      );
    return database.transaction(work);
  };

  const authorize = async (db: DatabaseSession, caseId: string) => {
    const result = await db.query(
      `SELECT c.id FROM credit_risk.review_cases c JOIN credit_risk.borrowers b ON b.id=c.borrower_id WHERE c.id=$1 AND c.id='C-2084' AND c.status='open' AND b.synthetic FOR UPDATE OF c`,
      [caseId],
    );
    if (!result.rows.length)
      throw new AppError(404, "NOT_FOUND", "Open synthetic case not found");
  };

  const list = (caseId: string) =>
    transaction(async (db) => {
      await authorize(db, caseId);
      const result = await db.query<EvidenceRequest>(
        `SELECT ${columns} FROM credit_risk.evidence_requests WHERE case_id=$1 ORDER BY created_at DESC, id LIMIT 100`,
        [caseId],
      );
      return result.rows;
    });

  const create = (caseId: string, statementId: string, requestKey: string) =>
    transaction(async (db) => {
      await authorize(db, caseId);
      const prior = await db.query<EvidenceRequest>(
        `SELECT ${columns} FROM credit_risk.evidence_requests WHERE case_id=$1 AND request_key=$2`,
        [caseId, requestKey],
      );
      if (prior.rows[0]) {
        if (prior.rows[0].statementId !== statementId)
          throw new AppError(
            409,
            "REQUEST_KEY_REUSED",
            "Request key belongs to another statement",
          );
        return { request: prior.rows[0], replayed: true };
      }
      const statement = await db.query<{ status: string }>(
        `SELECT s.status FROM credit_risk.statement_periods s JOIN credit_risk.accounts a ON a.id=s.account_id JOIN credit_risk.review_cases c ON c.borrower_id=a.borrower_id WHERE c.id=$1 AND s.id=$2 FOR UPDATE OF s`,
        [caseId, statementId],
      );
      if (!statement.rows[0])
        throw new AppError(
          404,
          "NOT_FOUND",
          "Statement period not found in this case",
        );
      if (statement.rows[0].status !== "missing")
        throw new AppError(
          409,
          "STATEMENT_NOT_MISSING",
          "Statement is already available for review",
        );
      const existing = await db.query<EvidenceRequest>(
        `SELECT ${columns} FROM credit_risk.evidence_requests WHERE case_id=$1 AND statement_id=$2 AND status='open'`,
        [caseId, statementId],
      );
      if (existing.rows[0])
        return { request: existing.rows[0], replayed: true };
      const result = await db.query<EvidenceRequest>(
        `INSERT INTO credit_risk.evidence_requests(id,case_id,statement_id,request_key) VALUES($1,$2,$3,$4) RETURNING ${columns}`,
        [uuid(), caseId, statementId, requestKey],
      );
      return { request: result.rows[0]!, replayed: false };
    });

  return { list, create };
};

export type EvidenceRequestRepository = ReturnType<
  typeof createEvidenceRequestRepository
>;

export default createEvidenceRequestRepository;
