import { v4 as uuid } from "uuid";

import type { DatabaseSession } from "@connection/database";
import type {
  StatementVerification,
  StatementValues,
} from "@src/validations/legacy/statement-verification.schema";
import type { AppDatabase } from "@repositories/borrower.repository";
import { AppError } from "@utils/app-error";

const columns = `id::text,case_id AS "caseId",document_id::text AS "documentId",extraction_id::text AS "extractionId",statement_id AS "statementId",verified_at::text AS "verifiedAt",reviewed_values AS "values"`;

const createStatementVerificationRepository = (database: AppDatabase) => {
  const transaction = <T>(work: (db: DatabaseSession) => Promise<T>) => {
    if (!database.configured || !database.transaction)
      throw new AppError(
        503,
        "DATABASE_UNAVAILABLE",
        "Statement verification unavailable",
      );
    return database.transaction(work);
  };

  const owner = async (
    db: DatabaseSession,
    caseId: string,
    documentId: string,
    write = false,
  ) => {
    const result = await db.query<{
      borrowerId: string;
      accountId: string;
      period: string;
      statementId: string;
      requestId: string;
      requestStatus: string;
      statementStatus: string;
    }>(
      `SELECT b.id AS "borrowerId",s.account_id AS "accountId",s.period::text AS period,s.id AS "statementId",r.id::text AS "requestId",r.status AS "requestStatus",s.status AS "statementStatus" FROM credit_risk.statement_documents d JOIN credit_risk.review_cases c ON c.id=d.case_id JOIN credit_risk.borrowers b ON b.id=c.borrower_id JOIN credit_risk.evidence_requests r ON r.id=d.request_id AND r.case_id=c.id JOIN credit_risk.statement_periods s ON s.id=r.statement_id JOIN credit_risk.accounts a ON a.id=s.account_id AND a.borrower_id=b.id WHERE c.id=$1 AND c.id='C-2084' AND b.synthetic AND d.id=$2 AND (NOT $3::boolean OR c.status='open') FOR UPDATE OF c`,
      [caseId, documentId, write],
    );
    if (!result.rows[0])
      throw new AppError(
        404,
        "NOT_FOUND",
        "Statement source not found in this synthetic case",
      );
    return result.rows[0];
  };

  const list = (caseId: string, documentId: string) =>
    transaction(async (db) => {
      await owner(db, caseId, documentId);
      return (
        await db.query<StatementVerification>(
          `SELECT ${columns} FROM credit_risk.statement_verifications WHERE case_id=$1 AND document_id=$2 ORDER BY verified_at DESC LIMIT 1`,
          [caseId, documentId],
        )
      ).rows;
    });

  const create = (
    caseId: string,
    documentId: string,
    extractionId: string,
    values: StatementValues,
    requestKey: string,
  ) =>
    transaction(async (db) => {
      const context = await owner(db, caseId, documentId, true);
      const prior = await db.query<
        StatementVerification & { matches: boolean }
      >(
        `SELECT ${columns},(document_id=$3 AND extraction_id=$4 AND reviewed_values=$5::jsonb) AS matches FROM credit_risk.statement_verifications WHERE case_id=$1 AND request_key=$2`,
        [caseId, requestKey, documentId, extractionId, JSON.stringify(values)],
      );
      if (prior.rows[0]) {
        const { matches, ...verification } = prior.rows[0];
        if (!matches)
          throw new AppError(
            409,
            "REQUEST_KEY_REUSED",
            "Verification key belongs to different reviewed values",
          );
        return { verification, replayed: true };
      }
      if (
        context.requestStatus !== "open" ||
        context.statementStatus !== "pending_verification"
      )
        throw new AppError(
          409,
          "STATEMENT_UNAVAILABLE",
          "This statement is no longer awaiting verification",
        );
      if (
        values.borrowerId !== context.borrowerId ||
        values.accountId !== context.accountId ||
        values.period !== context.period
      )
        throw new AppError(
          409,
          "STATEMENT_MISMATCH",
          "Reviewed borrower, account and period must match the requested statement",
        );
      const extraction = await db.query(
        `SELECT id FROM credit_risk.statement_extractions WHERE case_id=$1 AND document_id=$2 AND id=$3 AND status='succeeded'`,
        [caseId, documentId, extractionId],
      );
      if (!extraction.rows.length)
        throw new AppError(
          409,
          "EXTRACTION_UNAVAILABLE",
          "A completed extraction from this source is required",
        );
      const transactions = await db.query(
        `SELECT id FROM credit_risk.transactions WHERE statement_id=$1 LIMIT 1`,
        [context.statementId],
      );
      if (transactions.rows.length)
        throw new AppError(
          409,
          "STATEMENT_CONFLICT",
          "Existing statement transactions require review before verification",
        );
      const saved = await db.query<StatementVerification>(
        `INSERT INTO credit_risk.statement_verifications(id,case_id,document_id,extraction_id,statement_id,request_key,reviewed_values) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING ${columns}`,
        [
          uuid(),
          caseId,
          documentId,
          extractionId,
          context.statementId,
          requestKey,
          JSON.stringify(values),
        ],
      );
      const verification = saved.rows[0]!;
      for (const row of values.transactions) {
        await db.query(
          `INSERT INTO credit_risk.transactions(id,statement_id,booked_on,amount_paise,description,source_ref) VALUES($1,$2,$3,$4,$5,$6)`,
          [
            `TX-${uuid()}`,
            context.statementId,
            row.bookedOn,
            row.amountPaise,
            row.description,
            `document:${documentId}:page:1:row:${row.row}`,
          ],
        );
      }
      await db.query(
        `UPDATE credit_risk.statement_periods SET status='verified',verified_at=$2,source_ref=$3 WHERE id=$1`,
        [
          context.statementId,
          verification.verifiedAt,
          `document:${documentId}:page:1`,
        ],
      );
      await db.query(
        `UPDATE credit_risk.evidence_requests SET status='fulfilled',fulfilled_at=$2 WHERE id=$1`,
        [context.requestId, verification.verifiedAt],
      );
      return { verification, replayed: false };
    });

  return { list, create };
};

export type StatementVerificationRepository = ReturnType<
  typeof createStatementVerificationRepository
>;

export default createStatementVerificationRepository;
