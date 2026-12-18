import type { QueryResultRow } from "pg";

import type { Database, HealthDatabase } from "@connection/database";
import type {
  Borrower,
  BorrowerWorkspace,
  Policy,
} from "@src/types/legacy/borrower.types";
import { AppError } from "@utils/app-error";

export type AppDatabase = HealthDatabase &
  Partial<Pick<Database, "query" | "transaction">>;

const createBorrowerRepository = (database: AppDatabase) => {
  const query = <Row extends QueryResultRow>(
    text: string,
    params: unknown[] = [],
  ) => {
    if (!database.configured || !database.query)
      throw new AppError(
        503,
        "DATABASE_UNAVAILABLE",
        "Borrower data is unavailable",
      );
    return database.query<Row>(text, params);
  };

  const list = async () => {
    const result = await query<Borrower>(
      `SELECT id, name, assessment_date::text AS "assessmentDate", synthetic FROM credit_risk.borrowers ORDER BY id LIMIT 100`,
    );
    return result.rows;
  };

  const workspace = async (id: string, byCase = false) => {
    const result = await query<{ workspace: BorrowerWorkspace }>(
      `
      WITH borrower_case AS (
        SELECT b.id, b.name, b.assessment_date, b.synthetic, c.id AS case_id, c.status, c.title, c.created_at
        FROM credit_risk.borrowers b JOIN credit_risk.review_cases c ON c.borrower_id = b.id
        WHERE ${byCase ? "c.id" : "b.id"} = $1 ORDER BY c.created_at DESC, c.id LIMIT 1
      ), accounts AS (
        SELECT a.* FROM credit_risk.accounts a JOIN borrower_case b ON b.id = a.borrower_id
      ), loans AS (
        SELECT l.* FROM credit_risk.loans l JOIN borrower_case b ON b.id = l.borrower_id
      ), instalments AS (
        SELECT i.* FROM credit_risk.instalments i JOIN loans l ON l.id = i.loan_id
      ), repayments AS (
        SELECT r.* FROM credit_risk.repayments r JOIN instalments i ON i.id = r.instalment_id
        CROSS JOIN borrower_case b WHERE r.posted_on <= b.assessment_date AND r.verified_at::date <= b.assessment_date
      ), statements AS (
        SELECT s.* FROM credit_risk.statement_periods s JOIN accounts a ON a.id = s.account_id
        CROSS JOIN borrower_case b WHERE s.period < date_trunc('month', b.assessment_date)
      ), balances AS (
        SELECT i.due_on, greatest(i.principal_paise + i.interest_paise - coalesce(sum(r.amount_paise), 0), 0) AS remaining
        FROM instalments i CROSS JOIN borrower_case b LEFT JOIN repayments r ON r.instalment_id = i.id
        WHERE i.due_on <= b.assessment_date GROUP BY i.id, i.due_on, i.principal_paise, i.interest_paise
      )
      SELECT jsonb_build_object(
        'borrower', jsonb_build_object('id', b.id, 'name', b.name, 'assessmentDate', b.assessment_date::text, 'synthetic', b.synthetic),
        'reviewCase', jsonb_build_object('id', b.case_id, 'borrowerId', b.id, 'status', b.status, 'title', b.title, 'createdAt', b.created_at),
        'summary', jsonb_build_object('overduePaise', (SELECT coalesce(sum(remaining), 0)::text FROM balances),
          'daysOverdue', coalesce((SELECT b.assessment_date - min(due_on) FROM balances WHERE remaining > 0), 0),
          'missingStatementMonths', (SELECT count(*) FROM statements WHERE status <> 'verified' OR verified_at > statement_timestamp())),
        'evidence', jsonb_build_object(
          'accounts', coalesce((SELECT jsonb_agg(jsonb_build_object('id', id, 'label', label, 'maskedNumber', masked_number, 'currency', currency) ORDER BY id) FROM accounts), '[]'),
          'loans', coalesce((SELECT jsonb_agg(jsonb_build_object('id', id, 'product', product, 'principalPaise', principal_paise::text, 'openedOn', opened_on::text, 'scope', scope) ORDER BY id) FROM loans), '[]'),
          'instalments', coalesce((SELECT jsonb_agg(jsonb_build_object('id', id, 'loanId', loan_id, 'dueOn', due_on::text, 'principalPaise', principal_paise::text, 'interestPaise', interest_paise::text, 'sourceRef', source_ref) ORDER BY due_on, id) FROM instalments), '[]'),
          'repayments', coalesce((SELECT jsonb_agg(jsonb_build_object('id', id, 'instalmentId', instalment_id, 'amountPaise', amount_paise::text, 'postedOn', posted_on::text, 'verifiedAt', verified_at, 'sourceRef', source_ref) ORDER BY posted_on, id) FROM repayments), '[]'),
          'transfers', coalesce((SELECT jsonb_agg(jsonb_build_object('id', t.id, 'accountId', account_id, 'amountPaise', amount_paise::text, 'receivedOn', received_on::text, 'reference', reference, 'status', status, 'sourceRef', source_ref) ORDER BY t.id) FROM credit_risk.transfers t JOIN accounts a ON a.id = t.account_id WHERE t.received_on <= b.assessment_date), '[]'),
          'statements', coalesce((SELECT jsonb_agg(jsonb_build_object('id', id, 'accountId', account_id, 'period', period::text, 'status', CASE WHEN verified_at > statement_timestamp() THEN 'pending_verification' ELSE status END, 'sourceRef', source_ref, 'verifiedAt', verified_at) ORDER BY period, id) FROM statements), '[]'),
          'transactions', coalesce((SELECT jsonb_agg(jsonb_build_object('id', t.id, 'statementId', statement_id, 'bookedOn', booked_on::text, 'amountPaise', amount_paise::text, 'description', description, 'sourceRef', t.source_ref) ORDER BY booked_on, t.id) FROM credit_risk.transactions t JOIN statements s ON s.id = t.statement_id WHERE s.status = 'verified' AND s.verified_at <= statement_timestamp() AND t.booked_on <= b.assessment_date), '[]')
        ),
        'assessments', coalesce((SELECT jsonb_agg(jsonb_build_object('id', id, 'assessedAt', assessed_at, 'policyVersionId', policy_version_id, 'inputs', inputs, 'results', results, 'evidenceRefs', evidence_refs) ORDER BY assessed_at DESC, id) FROM credit_risk.assessments WHERE case_id = b.case_id), '[]'),
        'investigations', coalesce((SELECT jsonb_agg(jsonb_build_object('id', id, 'agent', agent, 'status', status, 'findings', findings, 'startedAt', started_at, 'completedAt', completed_at) ORDER BY started_at DESC, id) FROM credit_risk.investigations WHERE case_id = b.case_id), '[]'),
        'axisCheck', 'not_configured'
      ) AS workspace FROM borrower_case b`,
      [id],
    );
    return result.rows[0]?.workspace;
  };

  const policies = async () => {
    const result = await query<Policy>(
      `SELECT id, issuer, title, version, source_url AS "sourceUrl", retrieved_on::text AS "retrievedOn", effective_from::text AS "effectiveFrom", assessment_date::text AS "assessmentDate", clause_ref AS "clauseRef", passage, scope, configuration_status AS "configurationStatus", content_sha256 AS "contentSha256" FROM credit_risk.policy_versions ORDER BY issuer DESC, id LIMIT 100`,
    );
    return result.rows;
  };

  return { list, workspace, policies };
};

export type BorrowerRepository = ReturnType<typeof createBorrowerRepository>;

export default createBorrowerRepository;
