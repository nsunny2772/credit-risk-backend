import { v4 as uuid } from "uuid";

import type { DatabaseSession } from "@connection/database";
import type { StatementDocument } from "@src/types/legacy/statement-document.types";
import type { AppDatabase } from "@repositories/borrower.repository";
import { AppError } from "@utils/app-error";

const columns = `id::text, case_id AS "caseId", request_id::text AS "requestId", sha256, width, height, created_at::text AS "createdAt"`;

const createStatementDocumentRepository = (database: AppDatabase) => {
  const transaction = <T>(work: (db: DatabaseSession) => Promise<T>) => {
    if (!database.configured || !database.transaction)
      throw new AppError(
        503,
        "DATABASE_UNAVAILABLE",
        "Statement documents unavailable",
      );
    return database.transaction(work);
  };

  const authorize = async (
    db: DatabaseSession,
    caseId: string,
    write = false,
  ) => {
    const result = await db.query(
      `SELECT c.id FROM credit_risk.review_cases c JOIN credit_risk.borrowers b ON b.id=c.borrower_id WHERE c.id=$1 AND c.id='C-2084' AND b.synthetic AND (NOT $2::boolean OR c.status='open') FOR UPDATE OF c`,
      [caseId, write],
    );
    if (!result.rows.length)
      throw new AppError(404, "NOT_FOUND", "Synthetic case unavailable");
  };

  const list = (caseId: string, requestId: string) =>
    transaction(async (db) => {
      await authorize(db, caseId);
      const owner = await db.query(
        "SELECT id FROM credit_risk.evidence_requests WHERE case_id=$1 AND id=$2",
        [caseId, requestId],
      );
      if (!owner.rows.length)
        throw new AppError(
          404,
          "NOT_FOUND",
          "Evidence request not found in this case",
        );
      const result = await db.query<StatementDocument>(
        `SELECT ${columns} FROM credit_risk.statement_documents WHERE case_id=$1 AND request_id=$2 ORDER BY created_at DESC, id`,
        [caseId, requestId],
      );
      return result.rows;
    });

  const content = (caseId: string, documentId: string) =>
    transaction(async (db) => {
      await authorize(db, caseId);
      const result = await db.query<{ content: Buffer }>(
        `SELECT content FROM credit_risk.statement_documents WHERE case_id=$1 AND id=$2`,
        [caseId, documentId],
      );
      if (!result.rows[0])
        throw new AppError(404, "NOT_FOUND", "Document not found in this case");
      return result.rows[0].content;
    });

  const create = (
    caseId: string,
    requestId: string,
    requestKey: string,
    image: { content: Buffer; sha256: string; width: number; height: number },
  ) =>
    transaction(async (db) => {
      await authorize(db, caseId, true);
      const prior = await db.query<StatementDocument>(
        `SELECT ${columns} FROM credit_risk.statement_documents WHERE case_id=$1 AND request_key=$2`,
        [caseId, requestKey],
      );
      if (prior.rows[0]) {
        if (
          prior.rows[0].requestId !== requestId ||
          prior.rows[0].sha256 !== image.sha256
        )
          throw new AppError(
            409,
            "REQUEST_KEY_REUSED",
            "Upload key belongs to a different document",
          );
        return { document: prior.rows[0], replayed: true };
      }
      const request = await db.query<{
        statement_id: string;
        statement_status: string;
      }>(
        `SELECT r.statement_id, s.status AS statement_status FROM credit_risk.evidence_requests r JOIN credit_risk.statement_periods s ON s.id=r.statement_id JOIN credit_risk.accounts a ON a.id=s.account_id JOIN credit_risk.review_cases c ON c.borrower_id=a.borrower_id AND c.id=r.case_id WHERE r.case_id=$1 AND r.id=$2 AND r.status='open' FOR UPDATE OF r,s`,
        [caseId, requestId],
      );
      if (!request.rows[0])
        throw new AppError(
          404,
          "NOT_FOUND",
          "Open evidence request not found in this case",
        );
      if (request.rows[0].statement_status === "verified")
        throw new AppError(
          409,
          "STATEMENT_VERIFIED",
          "Statement is already verified",
        );
      const count = await db.query<{ count: number }>(
        "SELECT count(*)::int AS count FROM credit_risk.statement_documents WHERE case_id=$1",
        [caseId],
      );
      if (count.rows[0]!.count >= 10)
        throw new AppError(
          409,
          "DOCUMENT_LIMIT",
          "Synthetic case document limit reached",
        );
      const result = await db.query<StatementDocument>(
        `INSERT INTO credit_risk.statement_documents(id,case_id,request_id,request_key,content,sha256,width,height) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING ${columns}`,
        [
          uuid(),
          caseId,
          requestId,
          requestKey,
          image.content,
          image.sha256,
          image.width,
          image.height,
        ],
      );
      await db.query(
        `UPDATE credit_risk.statement_periods SET status='pending_verification' WHERE id=$1`,
        [request.rows[0].statement_id],
      );
      return { document: result.rows[0]!, replayed: false };
    });

  return { list, content, create };
};

export type StatementDocumentRepository = ReturnType<
  typeof createStatementDocumentRepository
>;

export default createStatementDocumentRepository;
