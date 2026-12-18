import { createHash } from "node:crypto";

import type { AppDatabase } from "@repositories/borrower.repository";
import type { EmbeddingService } from "@services/embedding.service";
import createSessionService from "@services/session.service";
import { AppError } from "@utils/app-error";

export interface PolicyPassage {
  id: string;
  policyVersionId: string;
  title: string;
  version: string;
  pageNumber: number;
  clauseRef: string;
  content: string;
  contentSha256: string;
  distance: number;
}
const createPolicySearchRepository = (
  database: AppDatabase,
  embeddings: EmbeddingService,
) => {
  const sessions = createSessionService(database);
  const search = async (
    query: string,
    productCode: string,
    assessmentDate: string,
    policyVersionId?: string,
  ) => {
    const [vector] = await embeddings.embed([query]);
    const result = await sessions.run({
      run: async (db) => {
        const rows = await db.query<PolicyPassage>(
          `WITH scoped AS MATERIALIZED (
        SELECT c.id,c.policy_version_id,c.page_number,c.clause_ref,c.content,c.content_sha256,c.embedding,p.title,p.version
        FROM underwriting.policy_chunks c JOIN underwriting.policy_versions p ON p.id=c.policy_version_id
        WHERE p.product_code=$1 AND p.status='approved'
          AND p.effective_from <= $2::date AND (p.effective_to IS NULL OR p.effective_to >= $2::date)
          AND ($3::uuid IS NULL OR p.id=$3::uuid) AND c.embedding_model='BAAI/bge-m3' AND c.embedding_revision=$4
        ) SELECT id,policy_version_id AS "policyVersionId",page_number AS "pageNumber",clause_ref AS "clauseRef",content,content_sha256 AS "contentSha256",title,version,embedding <=> $5::vector AS distance
        FROM scoped ORDER BY distance,id LIMIT 10`,
          [
            productCode,
            assessmentDate,
            policyVersionId ?? null,
            embeddings.revision,
            JSON.stringify(vector),
          ],
        );
        for (const passage of rows.rows)
          if (
            createHash("sha256").update(passage.content).digest("hex") !==
            passage.contentSha256
          )
            throw new AppError(
              503,
              "POLICY_INTEGRITY",
              "Policy evidence failed its integrity check",
            );
        return rows.rows;
      },
    });
    return result;
  };
  return { search };
};
export default createPolicySearchRepository;
