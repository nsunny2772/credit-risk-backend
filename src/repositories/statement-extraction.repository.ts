import { v4 as uuid } from "uuid";

import type { DatabaseSession } from "@connection/database";
import type {
  ExtractedStatement,
  StatementExtraction,
} from "@src/validations/legacy/statement-extraction.schema";
import type { AppDatabase } from "@repositories/borrower.repository";
import { AppError } from "@utils/app-error";

const columns = `id::text, case_id AS "caseId", document_id::text AS "documentId", status, result, error, created_at::text AS "createdAt", completed_at::text AS "completedAt"`;

const createStatementExtractionRepository = (database: AppDatabase) => {
  const transaction = <T>(work: (db: DatabaseSession) => Promise<T>) => {
    if (!database.configured || !database.transaction)
      throw new AppError(
        503,
        "DATABASE_UNAVAILABLE",
        "Statement extraction data unavailable",
      );
    return database.transaction(work);
  };

  const authorize = async (
    db: DatabaseSession,
    caseId: string,
    documentId: string,
    write = false,
  ) => {
    const owner = await db.query<{ content: Buffer | null }>(
      `SELECT CASE WHEN $3::boolean THEN d.content ELSE NULL END AS content FROM credit_risk.statement_documents d JOIN credit_risk.review_cases c ON c.id=d.case_id JOIN credit_risk.borrowers b ON b.id=c.borrower_id JOIN credit_risk.evidence_requests r ON r.id=d.request_id WHERE c.id=$1 AND c.id='C-2084' AND b.synthetic AND d.id=$2 AND (NOT $3::boolean OR (c.status='open' AND r.status='open')) FOR UPDATE OF c`,
      [caseId, documentId, write],
    );
    if (!owner.rows[0])
      throw new AppError(
        404,
        "NOT_FOUND",
        "Statement source unavailable in this case",
      );
    return owner.rows[0].content;
  };

  const recover = (db: DatabaseSession, caseId: string) =>
    db.query(
      `UPDATE credit_risk.statement_extractions SET status='failed',completed_at=clock_timestamp(),error='{"code":"OCR_INTERRUPTED","message":"Extraction was interrupted; retry the saved source"}'::jsonb WHERE case_id=$1 AND status='running' AND created_at < now()-interval '180 seconds'`,
      [caseId],
    );

  const list = (caseId: string, documentId: string) =>
    transaction(async (db) => {
      await authorize(db, caseId, documentId);
      await recover(db, caseId);
      return (
        await db.query<StatementExtraction>(
          `SELECT ${columns} FROM credit_risk.statement_extractions WHERE case_id=$1 AND document_id=$2 ORDER BY created_at DESC,id LIMIT 20`,
          [caseId, documentId],
        )
      ).rows;
    });

  const create = (caseId: string, documentId: string, requestKey: string) =>
    transaction(async (db) => {
      const content = await authorize(db, caseId, documentId, true);
      await recover(db, caseId);
      const prior = await db.query<StatementExtraction>(
        `SELECT ${columns} FROM credit_risk.statement_extractions WHERE case_id=$1 AND request_key=$2`,
        [caseId, requestKey],
      );
      if (prior.rows[0]) {
        if (prior.rows[0].documentId !== documentId)
          throw new AppError(
            409,
            "REQUEST_KEY_REUSED",
            "Extraction key belongs to another source",
          );
        return { extraction: prior.rows[0], replayed: true, content: null };
      }
      const active = await db.query(
        `SELECT id FROM credit_risk.statement_extractions WHERE case_id=$1 AND status='running'`,
        [caseId],
      );
      if (active.rows.length)
        throw new AppError(
          409,
          "OCR_BUSY",
          "Another statement extraction is running; wait before retrying",
        );
      const count = await db.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM credit_risk.statement_extractions WHERE case_id=$1`,
        [caseId],
      );
      if (count.rows[0]!.count >= 30)
        throw new AppError(
          409,
          "EXTRACTION_LIMIT",
          "Synthetic extraction limit reached",
        );
      const result = await db.query<StatementExtraction>(
        `INSERT INTO credit_risk.statement_extractions(id,case_id,document_id,request_key,status) VALUES($1,$2,$3,$4,'running') RETURNING ${columns}`,
        [uuid(), caseId, documentId, requestKey],
      );
      return { extraction: result.rows[0]!, replayed: false, content };
    });

  const finish = (
    caseId: string,
    extractionId: string,
    result: ExtractedStatement | null,
    error: StatementExtraction["error"],
  ) =>
    transaction(async (db) => {
      await db.query(
        `UPDATE credit_risk.statement_extractions SET status=$3,result=$4,error=$5,completed_at=clock_timestamp() WHERE case_id=$1 AND id=$2 AND status='running'`,
        [
          caseId,
          extractionId,
          result ? "succeeded" : "failed",
          result ? JSON.stringify(result) : null,
          error ? JSON.stringify(error) : null,
        ],
      );
    });

  return { list, create, finish };
};

export type StatementExtractionRepository = ReturnType<
  typeof createStatementExtractionRepository
>;

export default createStatementExtractionRepository;
