import { createHash } from "node:crypto";

import type { Identity } from "@models/underwriting.model";
import type { AppDatabase } from "@repositories/borrower.repository";
import type { EmbeddingService } from "@services/embedding.service";
import createTenantService from "@services/tenant.service";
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
const createTenantPolicyRepository = (
  database: AppDatabase,
  embeddings: EmbeddingService,
) => {
  const tenants = createTenantService(database);
  const search = async (
    identity: Identity,
    organizationId: string,
    query: string,
    productCode: string,
    assessmentDate: string,
    policyVersionId?: string,
  ) => {
    const allowed = [
      "owner",
      "admin",
      "analyst",
      "reviewer",
      "viewer",
    ] as const;
    await tenants.authorized({
      identity: identity,
      organizationId: organizationId,
      allowed: allowed,
      run: async () => undefined,
    });
    const [vector] = await embeddings.embed([query]);
    return tenants.authorized({
      identity: identity,
      organizationId: organizationId,
      allowed: allowed,
      run: async (db) => {
        const result = await db.query<PolicyPassage>(
          `WITH scoped AS MATERIALIZED (
        SELECT c.id,c.policy_version_id,c.page_number,c.clause_ref,c.content,c.content_sha256,c.embedding,p.title,p.version
        FROM underwriting.policy_chunks c JOIN underwriting.policy_versions p ON p.organization_id=c.organization_id AND p.id=c.policy_version_id
        WHERE c.organization_id=$1 AND p.organization_id=$1 AND p.product_code=$2 AND p.status='approved'
          AND p.effective_from <= $3::date AND (p.effective_to IS NULL OR p.effective_to >= $3::date)
          AND ($4::uuid IS NULL OR p.id=$4::uuid) AND c.embedding_model='BAAI/bge-m3' AND c.embedding_revision=$5
        ) SELECT id,policy_version_id AS "policyVersionId",page_number AS "pageNumber",clause_ref AS "clauseRef",content,content_sha256 AS "contentSha256",title,version,embedding <=> $6::vector AS distance
        FROM scoped ORDER BY distance,id LIMIT 10`,
          [
            organizationId,
            productCode,
            assessmentDate,
            policyVersionId ?? null,
            embeddings.revision,
            JSON.stringify(vector),
          ],
        );
        for (const passage of result.rows)
          if (
            createHash("sha256").update(passage.content).digest("hex") !==
            passage.contentSha256
          )
            throw new AppError(
              503,
              "POLICY_INTEGRITY",
              "Policy evidence failed its integrity check",
            );
        return result.rows;
      },
    });
  };
  return { search };
};
export default createTenantPolicyRepository;
