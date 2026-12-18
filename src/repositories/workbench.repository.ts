import type { QueryResultRow } from "pg";

import type { InvestigationRun } from "@src/validations/legacy/investigation.schema";
import type {
  ActivityEvent,
  PortfolioBorrower,
  ReviewQueue,
} from "@src/types/legacy/workbench.types";
import type { AppDatabase } from "@repositories/borrower.repository";
import { AppError } from "@utils/app-error";

const createWorkbenchRepository = (database: AppDatabase) => {
  const query = <Row extends QueryResultRow>(
    sql: string,
    params: unknown[] = [],
  ) => {
    if (!database.configured || !database.query)
      throw new AppError(
        503,
        "DATABASE_UNAVAILABLE",
        "Workbench records unavailable",
      );
    return database.query<Row>(sql, params);
  };

  const requireCase = async (caseId: string) => {
    const found = await query(
      `SELECT c.id FROM credit_risk.review_cases c JOIN credit_risk.borrowers b ON b.id=c.borrower_id WHERE c.id=$1 AND c.id='C-2084' AND b.synthetic`,
      [caseId],
    );
    if (!found.rows.length)
      throw new AppError(404, "NOT_FOUND", "Synthetic case not found");
  };

  const portfolio = async () => {
    const result = await query<PortfolioBorrower>(`
      WITH balances AS (
        SELECT b.id AS borrower_id,i.due_on,greatest(i.principal_paise+i.interest_paise-coalesce(sum(r.amount_paise),0),0) AS remaining
        FROM credit_risk.borrowers b JOIN credit_risk.loans l ON l.borrower_id=b.id JOIN credit_risk.instalments i ON i.loan_id=l.id
        LEFT JOIN credit_risk.repayments r ON r.instalment_id=i.id AND r.posted_on<=b.assessment_date AND r.verified_at::date<=b.assessment_date
        WHERE b.synthetic AND b.id='B-2084' AND i.due_on<=b.assessment_date GROUP BY b.id,i.id
      )
      SELECT b.id,b.name,b.assessment_date::text AS "assessmentDate",b.synthetic,
        coalesce((SELECT sum(remaining) FROM balances WHERE borrower_id=b.id),0)::text AS "overduePaise",
        coalesce((SELECT b.assessment_date-min(due_on) FROM balances WHERE borrower_id=b.id AND remaining>0),0)::int AS "daysOverdue",
        (SELECT count(*)::int FROM credit_risk.statement_periods s JOIN credit_risk.accounts a ON a.id=s.account_id WHERE a.borrower_id=b.id AND s.period<date_trunc('month',b.assessment_date) AND (s.status<>'verified' OR s.verified_at>statement_timestamp())) AS "missingStatementMonths",
        (SELECT count(*)::int FROM credit_risk.review_cases c WHERE c.borrower_id=b.id AND c.status='open') AS "openCaseCount",
        (SELECT count(*)::int FROM credit_risk.evidence_requests r JOIN credit_risk.review_cases c ON c.id=r.case_id WHERE c.borrower_id=b.id AND r.status='open') AS "openRequestCount",
        latest.id AS "lastAssessmentId",latest.results->>'status' AS "lastAssessmentStatus"
      FROM credit_risk.borrowers b LEFT JOIN LATERAL (
        SELECT a.id,a.results FROM credit_risk.assessments a JOIN credit_risk.review_cases c ON c.id=a.case_id WHERE c.borrower_id=b.id ORDER BY a.sequence DESC LIMIT 1
      ) latest ON true WHERE b.synthetic AND b.id='B-2084' ORDER BY b.id LIMIT 100`);
    return result.rows;
  };

  const queue = async () => {
    const result = await query<{ queue: ReviewQueue }>(`
      WITH cases AS (SELECT c.*,b.name FROM credit_risk.review_cases c JOIN credit_risk.borrowers b ON b.id=c.borrower_id WHERE c.id='C-2084' AND b.synthetic)
      SELECT jsonb_build_object('cases',coalesce((SELECT jsonb_agg(row) FROM (
        SELECT c.id,c.borrower_id AS "borrowerId",c.name AS "borrowerName",c.title,c.status,c.created_at::text AS "createdAt",
        (SELECT count(*)::int FROM credit_risk.evidence_requests r WHERE r.case_id=c.id AND r.status='open') AS "openRequestCount",
        (SELECT count(*)::int FROM credit_risk.transfers t JOIN credit_risk.accounts a ON a.id=t.account_id WHERE a.borrower_id=c.borrower_id AND t.status='unallocated') AS "unallocatedTransferCount"
        FROM cases c ORDER BY c.created_at DESC LIMIT 100
      ) row),'[]'::jsonb),'requests',coalesce((SELECT jsonb_agg(row) FROM (
        SELECT r.id::text,r.case_id AS "caseId",r.statement_id AS "statementId",r.status,r.created_at::text AS "createdAt",r.fulfilled_at::text AS "fulfilledAt",c.borrower_id AS "borrowerId",s.account_id AS "accountId",s.period::text,
        (SELECT count(*)::int FROM credit_risk.statement_documents d WHERE d.request_id=r.id) AS "documentCount"
        FROM credit_risk.evidence_requests r JOIN cases c ON c.id=r.case_id JOIN credit_risk.statement_periods s ON s.id=r.statement_id ORDER BY r.created_at DESC LIMIT 100
      ) row),'[]'::jsonb)) AS queue`);
    return result.rows[0]!.queue;
  };

  const activity = async (caseId?: string) => {
    if (caseId) await requireCase(caseId);
    const result = await query<ActivityEvent>(
      `
      WITH cases AS (SELECT c.*,b.id AS borrower FROM credit_risk.review_cases c JOIN credit_risk.borrowers b ON b.id=c.borrower_id WHERE c.id='C-2084' AND b.synthetic AND ($1::text IS NULL OR c.id=$1)),
      events AS (
        SELECT 'case:'||c.id AS id,'case_opened' AS kind,c.created_at AS occurred,c.id AS case_id,c.borrower,c.id AS record_id,jsonb_build_object('title',c.title) AS detail FROM cases c
        UNION ALL SELECT 'assessment:'||a.id,'assessment_recorded',a.assessed_at,c.id,c.borrower,a.id,jsonb_build_object('status',a.results->>'status','daysOverdue',a.results->'daysOverdue','overduePaise',a.results->>'overduePaise','policyVersionId',a.policy_version_id) FROM credit_risk.assessments a JOIN cases c ON c.id=a.case_id
        UNION ALL SELECT 'request:'||r.id::text,'statement_requested',r.created_at,c.id,c.borrower,r.id::text,jsonb_build_object('statementId',r.statement_id) FROM credit_risk.evidence_requests r JOIN cases c ON c.id=r.case_id
        UNION ALL SELECT 'document:'||d.id::text,'statement_uploaded',d.created_at,c.id,c.borrower,d.id::text,jsonb_build_object('requestId',d.request_id,'sha256',d.sha256) FROM credit_risk.statement_documents d JOIN cases c ON c.id=d.case_id
        UNION ALL SELECT 'extraction:'||e.id::text||':start','extraction_started',e.created_at,c.id,c.borrower,e.document_id::text,jsonb_build_object('extractionId',e.id) FROM credit_risk.statement_extractions e JOIN cases c ON c.id=e.case_id
        UNION ALL SELECT 'extraction:'||e.id::text||':end','extraction_'||e.status,e.completed_at,c.id,c.borrower,e.document_id::text,jsonb_build_object('extractionId',e.id,'errorCode',e.error->>'code') FROM credit_risk.statement_extractions e JOIN cases c ON c.id=e.case_id WHERE e.completed_at IS NOT NULL
        UNION ALL SELECT 'verification:'||v.id::text,'statement_verified',v.verified_at,c.id,c.borrower,v.document_id::text,jsonb_build_object('verificationId',v.id,'extractionId',v.extraction_id,'statementId',v.statement_id) FROM credit_risk.statement_verifications v JOIN cases c ON c.id=v.case_id
        UNION ALL SELECT 'investigation:'||e.sequence::text,'investigation_'||coalesce(e.event->'detail'->>'type','updated'),e.recorded_at,c.id,c.borrower,r.id::text,
          jsonb_build_object('eventSequence',e.sequence::text,'agent',e.event->'detail'->>'agent','repaymentStatus',e.event->'state'->'run'->'agents'->'repayment'->>'status','cashFlowStatus',e.event->'state'->'run'->'agents'->'cash_flow'->>'status')
          FROM credit_risk.investigation_events e JOIN credit_risk.investigation_runs r ON r.id=e.run_id JOIN cases c ON c.id=r.case_id
      )
      SELECT id,kind,occurred::text AS "occurredAt",case_id AS "caseId",borrower AS "borrowerId",record_id AS "recordId",detail FROM events ORDER BY occurred DESC,id DESC LIMIT 200`,
      [caseId ?? null],
    );
    return result.rows;
  };

  const investigationEvent = async (caseId: string, sequence: string) => {
    await requireCase(caseId);
    const result = await query<{ run: InvestigationRun; recordedAt: string }>(
      `SELECT e.event->'state'->'run' AS run,e.recorded_at::text AS "recordedAt" FROM credit_risk.investigation_events e JOIN credit_risk.investigation_runs r ON r.id=e.run_id WHERE r.case_id=$1 AND e.sequence=$2`,
      [caseId, sequence],
    );
    if (!result.rows[0])
      throw new AppError(
        404,
        "NOT_FOUND",
        "Investigation event not found in this case",
      );
    return result.rows[0];
  };

  return { portfolio, queue, activity, investigationEvent };
};

export type WorkbenchRepository = ReturnType<typeof createWorkbenchRepository>;

export default createWorkbenchRepository;
