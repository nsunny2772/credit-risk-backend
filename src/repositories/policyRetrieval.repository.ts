import { z } from "zod";

import { businessDate } from "@utils/policy-applicability";

import {
  EmbeddingInputType,
  EMBEDDING_ERRORS,
} from "@constants/policy-embedding.constants";
import {
  POLICY_RETRIEVAL,
  RETRIEVAL_ERRORS,
} from "@constants/policy-retrieval.constants";
import { recordAuditEvent } from "@repositories/audit.repository";
import createTenantService from "@services/tenant.service";
import type {
  PolicyRetrievalDependencies,
  PolicyRetrievalService,
  PolicyPassage,
} from "@src/types/policy-retrieval.types";
import { throwError } from "@utils/throw-error";

const { INVALID, UNAVAILABLE, TOO_LARGE } = RETRIEVAL_ERRORS;
const schema = z.object({
  policyVersionId: z.uuid().optional(),
  productCode: z.string().trim().min(1).max(100),
  assessmentDate: z.iso.date().default(businessDate),
  query: z.string().trim().min(1).max(2000),
  topK: z
    .number()
    .int()
    .min(1)
    .max(POLICY_RETRIEVAL.MAX_TOP_K)
    .default(POLICY_RETRIEVAL.DEFAULT_TOP_K),
});
const createPolicyRetrievalRepository = ({
  database,
  provider,
}: PolicyRetrievalDependencies): PolicyRetrievalService => {
  const tenants = createTenantService(database);
  const search: PolicyRetrievalService["search"] = async (input) => {
    const started = performance.now();
    const parsed = schema.safeParse(input);
    if (!parsed.success) {
      const { code, message } = INVALID;
      throwError(400, code, message);
    }
    const { policyVersionId, productCode, assessmentDate, query, topK } =
      parsed.data;
    const { organizationId, identity } = input;
    const result = await tenants.authorized({
      identity,
      organizationId,
      allowed: ["owner", "admin", "analyst", "reviewer"],
      run: async (db, actor) => {
        const scope = [
          organizationId,
          policyVersionId ?? null,
          productCode,
          assessmentDate,
          provider.profile.id,
        ];
        const eligibility = `
          FROM underwriting.policy_vectors v
          JOIN underwriting.policy_embedding_runs e ON e.organization_id=v.organization_id AND e.id=v.embedding_run_id
          JOIN underwriting.policy_chunk_runs r ON r.organization_id=e.organization_id AND r.id=e.chunk_run_id
          JOIN underwriting.policy_versions p ON p.organization_id=r.organization_id AND p.id=r.policy_version_id
          JOIN underwriting.policy_document_chunks c ON c.organization_id=v.organization_id AND c.id=v.chunk_id AND c.run_id=r.id
          WHERE v.organization_id=$1 AND ($2::uuid IS NULL OR p.id=$2::uuid) AND ($3=ANY(p.product_codes) OR (cardinality(p.product_codes)=0 AND p.product_code=$3))
            AND p.status IN ('approved','retired') AND p.approved_at < ($4::date + interval '1 day') AT TIME ZONE 'Asia/Kolkata'
            AND (p.status<>'retired' OR p.retired_at IS NOT NULL)
            AND (p.retired_at IS NULL OR (p.retired_at AT TIME ZONE 'Asia/Kolkata')::date > $4::date)
            AND p.effective_from <= $4::date
            AND NOT EXISTS (SELECT 1 FROM underwriting.policy_versions successor WHERE successor.organization_id=p.organization_id AND successor.id<>p.id AND successor.effective_from>p.effective_from AND successor.policy_key=p.policy_key AND ($3=ANY(successor.product_codes) OR (cardinality(successor.product_codes)=0 AND successor.product_code=$3)) AND successor.approved_at < ($4::date + interval '1 day') AT TIME ZONE 'Asia/Kolkata' AND successor.effective_from <= $4::date AND (successor.retired_at IS NULL OR (successor.retired_at AT TIME ZONE 'Asia/Kolkata')::date >= successor.effective_from))
            AND NOT EXISTS (SELECT 1 FROM underwriting.document_removals removed WHERE removed.organization_id=p.organization_id AND removed.document_id=p.id AND (removed.removed_at AT TIME ZONE 'Asia/Kolkata')::date <= $4::date)
            AND (p.effective_to IS NULL OR p.effective_to >= $4::date)
            AND e.profile=$5 AND e.status='EMBEDDED' AND r.status='CHUNKED'
            AND e.acceptance_id=(SELECT a.id FROM underwriting.policy_chunk_acceptances a
              JOIN underwriting.policy_chunk_runs ar ON ar.organization_id=a.organization_id AND ar.id=a.chunk_run_id
              WHERE a.organization_id=$1 AND ar.document_id=r.document_id
              ORDER BY a.created_at DESC,a.id DESC LIMIT 1)`;
        const count = await db.query<{ count: string }>(
          `SELECT count(*)::text AS count ${eligibility}`,
          scope,
        );
        const total = Number(count.rows[0]?.count ?? 0);
        if (!total) {
          const { code, message } = UNAVAILABLE;
          if (policyVersionId) throwError(409, code, message);
          return { profile: provider.profile.id, passages: [] };
        }
        if (total > POLICY_RETRIEVAL.MAX_CANDIDATES) {
          const { code, message } = TOO_LARGE;
          throwError(422, code, message);
        }
        if (!provider.configured) {
          const { code, message } = EMBEDDING_ERRORS.NOT_CONFIGURED;
          throwError(503, code, message);
        }
        const vectors = await provider.embed({
          texts: [query],
          inputType: EmbeddingInputType.QUERY,
        });
        const vector = vectors[0];
        if (
          !vector ||
          vector.length !== provider.profile.dimensions ||
          vector.some((value) => !Number.isFinite(value))
        ) {
          const { code, message } = EMBEDDING_ERRORS.INVALID;
          throwError(503, code, message);
        }
        const passages = await db.query<PolicyPassage>(
          `
          SELECT v.organization_id AS "organizationId",r.policy_id AS "policyId",
            p.id AS "policyVersionId",p.title AS "policyTitle",p.version AS "policyVersion",r.document_id AS "documentId",
            c.id AS "chunkId",r.id AS "chunkRunId",e.id AS "embeddingRunId",c.text,
            1-(v.embedding <=> $6::vector) AS score,c.section_path AS "sectionPath",
            c.clause_reference AS "clauseReference",c.page_start AS "pageStart",c.page_end AS "pageEnd",
            c.source_element_ids AS "sourceElementIds",c.source_block_ids AS "sourceBlockIds"
          ${eligibility} AND v.dimensions=$8 AND e.dimensions=$8
          ORDER BY v.embedding <=> $6::vector,c.id LIMIT $7`,
          [...scope, JSON.stringify(vector), topK, provider.profile.dimensions],
        );
        await recordAuditEvent({
          db,
          actor,
          action: "policy.retrieved",
          resourceId:
            policyVersionId ??
            passages.rows[0]?.policyVersionId ??
            organizationId,
          details: {
            profile: provider.profile.id,
            resultCount: passages.rows.length,
            topK,
            durationMs: Math.round(performance.now() - started),
          },
        });
        return { profile: provider.profile.id, passages: passages.rows };
      },
    });
    return result;
  };
  return { search };
};
export default createPolicyRetrievalRepository;
