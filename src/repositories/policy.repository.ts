import type { AppDatabase } from "@repositories/borrower.repository";
import type { Policy } from "@src/types/legacy/borrower.types";
import { AppError } from "@utils/app-error";

const columns = `id, issuer, title, version, source_url AS "sourceUrl",
  retrieved_on::text AS "retrievedOn", effective_from::text AS "effectiveFrom",
  assessment_date::text AS "assessmentDate", clause_ref AS "clauseRef",
  passage, scope, configuration_status AS "configurationStatus",
  content_sha256 AS "contentSha256"`;

const createPolicyRepository = (database: AppDatabase) => {
  const query = (sql: string, params: unknown[]) => {
    if (!database.configured || !database.query)
      throw new AppError(
        503,
        "DATABASE_UNAVAILABLE",
        "Policy data is unavailable",
      );
    return database.query<Policy>(sql, params);
  };

  const search = async (text: string) => {
    const term = text.trim();
    if (!term || term.length > 500)
      throw new AppError(
        400,
        "INVALID_QUERY",
        "Use between 1 and 500 characters",
      );
    const result = await query(
      `SELECT ${columns} FROM credit_risk.policy_versions,
      websearch_to_tsquery('english', $1) AS term
      WHERE to_tsvector('english', title || ' ' || passage) @@ term
      ORDER BY ts_rank_cd(to_tsvector('english', title || ' ' || passage), term) DESC, id
      LIMIT 10`,
      [term],
    );
    return result.rows;
  };

  const exact = async (id: string, version: string) => {
    if (!id || !version || id.length > 200 || version.length > 500)
      throw new AppError(
        400,
        "INVALID_POLICY",
        "Policy ID and version are required",
      );
    const result = await query(
      `SELECT ${columns} FROM credit_risk.policy_versions WHERE id = $1 AND version = $2`,
      [id, version],
    );
    return result.rows[0];
  };

  return { search, exact };
};

export default createPolicyRepository;
