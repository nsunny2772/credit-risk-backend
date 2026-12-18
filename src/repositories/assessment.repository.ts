import type { DatabaseSession } from "@connection/database";
import type { SavedAssessment } from "@src/types/legacy/assessment.types";
import createBorrowerRepository, {
  type AppDatabase,
} from "@repositories/borrower.repository";
import { DEMO_POLICY_ID, evaluateOverdue } from "@services/policy-engine";
import { AppError } from "@utils/app-error";

const columns = `id, case_id AS "caseId", assessed_at AS "assessedAt", policy_version_id AS "policyVersionId", inputs, results, evidence_refs AS "evidenceRefs"`;

const createAssessmentRepository = (database: AppDatabase) => {
  const session = (): DatabaseSession => {
    if (!database.configured || !database.query)
      throw new AppError(
        503,
        "DATABASE_UNAVAILABLE",
        "Assessment data is unavailable",
      );
    return {
      configured: database.configured,
      query: database.query,
      check: database.check,
    };
  };

  const list = async (caseId: string) => {
    const db = session();
    const result = await db.query<SavedAssessment>(
      `SELECT ${columns} FROM credit_risk.assessments WHERE case_id = $1 ORDER BY sequence DESC LIMIT 100`,
      [caseId],
    );
    return result.rows;
  };

  const find = async (caseId: string, id: string) => {
    const result = await session().query<SavedAssessment>(
      `SELECT ${columns} FROM credit_risk.assessments WHERE case_id = $1 AND id = $2`,
      [caseId, id],
    );
    return result.rows[0];
  };

  const create = async (caseId: string, requestKey: string) => {
    session();
    if (!database.transaction)
      throw new AppError(
        503,
        "DATABASE_UNAVAILABLE",
        "Assessment transactions are unavailable",
      );
    return database.transaction(async (db) => {
      await db.query("SELECT pg_advisory_xact_lock(hashtext($1))", [caseId]);
      const existing = await db.query<SavedAssessment>(
        `SELECT ${columns} FROM credit_risk.assessments WHERE case_id = $1 AND request_key = $2`,
        [caseId, requestKey],
      );
      if (existing.rows[0])
        return { assessment: existing.rows[0], replayed: true };
      const borrowers = createBorrowerRepository(db);
      const workspace = await borrowers.workspace(caseId, true);
      if (!workspace)
        throw new AppError(404, "NOT_FOUND", "Borrower case not found");
      if (
        !workspace.borrower.synthetic ||
        workspace.reviewCase.status !== "open"
      )
        throw new AppError(
          409,
          "CASE_UNAVAILABLE",
          "Only open synthetic cases can be assessed",
        );
      const policy = (await borrowers.policies()).find(
        (row) => row.id === DEMO_POLICY_ID,
      );
      if (!policy)
        throw new AppError(
          409,
          "POLICY_NOT_CONFIGURED",
          "The dated RBI policy source is not configured",
        );
      const recorded = await db.query<{ recordedAt: Date }>(
        'SELECT clock_timestamp() AS "recordedAt"',
      );
      const inputs = {
        evidenceRecordedAt: recorded.rows[0]!.recordedAt.toISOString(),
        assessmentDate: workspace.borrower.assessmentDate,
        borrower: workspace.borrower,
        evidence: workspace.evidence,
        policy,
      };
      const results = evaluateOverdue(inputs);
      const evidenceRefs = [
        ...new Set([
          ...results.loans.flatMap((loan) =>
            loan.rows.flatMap((row) => row.evidenceRefs),
          ),
          ...results.observations.flatMap((row) => row.evidenceRefs),
        ]),
      ];
      const saved = await db.query<SavedAssessment>(
        `INSERT INTO credit_risk.assessments(id, case_id, assessed_at, policy_version_id, inputs, results, evidence_refs, request_key)
        VALUES (gen_random_uuid()::text, $1, clock_timestamp(), $2, $3, $4, $5, $6) RETURNING ${columns}`,
        [
          caseId,
          policy.id,
          JSON.stringify(inputs),
          JSON.stringify(results),
          JSON.stringify(evidenceRefs),
          requestKey,
        ],
      );
      if (!saved.rows[0]) throw new Error("Assessment could not be saved");
      return { assessment: saved.rows[0], replayed: false };
    });
  };

  const caseExists = async (caseId: string) =>
    Boolean(await createBorrowerRepository(session()).workspace(caseId, true));

  return { list, find, create, caseExists };
};

export type AssessmentRepository = ReturnType<
  typeof createAssessmentRepository
>;

export default createAssessmentRepository;
