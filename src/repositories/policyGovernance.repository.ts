import { createHash } from "node:crypto";

import {
  PolicyAction,
  PolicyStatus,
  POLICY_GOVERNANCE_ERRORS,
} from "@constants/policy-governance.constants";
import { MetadataStatus } from "@constants/policy-metadata.constants";
import { ChunkRunStatus } from "@constants/chunking.constants";
import { PolicyVersionEntity } from "@src/entities/policyVersion.entity";
import { DocumentEntity } from "@src/entities/document.entity";
import { DocumentRemovalEntity } from "@src/entities/documentRemoval.entity";
import { PolicyMetadataEntity } from "@src/entities/policyMetadata.entity";
import { PolicyChunkRunEntity } from "@src/entities/policyChunkRun.entity";
import { PolicyChunkAcceptanceEntity } from "@src/entities/policyChunkAcceptance.entity";
import { PolicyEmbeddingRunEntity } from "@src/entities/policyEmbeddingRun.entity";
import { PolicyDocumentChunkEntity } from "@src/entities/policyDocumentChunk.entity";
import { AuditEntity } from "@src/entities/audit.entity";
import type {
  PolicyRulesDependencies,
  PolicySourceTransition,
} from "@src/types/policy-rules.types";
import type { PolicyDetailsSelection } from "@src/types/policy-governance.types";
import createTenantService from "@services/tenant.service";
import { recordAuditEvent } from "@repositories/audit.repository";
import { requireEntityManager } from "@utils/entity-manager";
import {
  businessDate,
  policyDisplayStatus,
  versionProducts,
} from "@utils/policy-applicability";
import { throwError } from "@utils/throw-error";

const { CONFLICT, OVERLAP, REVIEW } = POLICY_GOVERNANCE_ERRORS;
const createPolicyGovernanceRepository = ({
  database,
  allowSelfPolicyApproval = false,
}: PolicyRulesDependencies) => {
  const tenants = createTenantService(database);
  const details = async ({
    identity,
    organizationId,
    policyVersionId,
  }: PolicyDetailsSelection) => {
    const result = await tenants.authorized({
      identity,
      organizationId,
      allowed: ["owner", "admin", "analyst", "reviewer", "viewer"],
      run: async (db, actor) => {
        const manager = requireEntityManager(db);
        const policy = await manager
          .getRepository(PolicyVersionEntity)
          .findOneBy({ organizationId, id: policyVersionId });
        if (!policy)
          throwError(404, "POLICY_NOT_FOUND", "Policy version not found");
        const versions = await manager.getRepository(PolicyVersionEntity).find({
          where: {
            organizationId,
            policyKey: policy.policyKey,
          },
          order: { approvedAt: "DESC", createdAt: "DESC" },
        });
        const history = await manager
          .getRepository(AuditEntity)
          .createQueryBuilder("audit")
          .where(
            "audit.organizationId=:organizationId AND (audit.resourceId=:policyVersionId OR audit.details->>'documentId'=CAST(:policyVersionId AS text))",
            { organizationId, policyVersionId },
          )
          .orderBy("audit.recordedAt", "DESC")
          .addOrderBy("audit.id", "DESC")
          .take(100)
          .getMany();
        const previous =
          versions.find(
            (version) => version.id === policy.supersedesVersionId,
          ) ??
          versions
            .filter(
              (version) =>
                version.id !== policy.id &&
                version.approvedAt &&
                versionProducts(version).some((code) =>
                  versionProducts(policy).includes(code),
                ),
            )
            .sort((a, b) =>
              (b.effectiveFrom ?? "").localeCompare(a.effectiveFrom ?? ""),
            )[0] ??
          null;
        const metadata = await manager
          .getRepository(PolicyMetadataEntity)
          .findOneBy({ organizationId, documentId: policyVersionId });
        const processing = await db.query<{ status: string }>(
          "SELECT status FROM underwriting.document_processing WHERE organization_id=$1 AND document_id=$2",
          [organizationId, policyVersionId],
        );
        const removed = await manager
          .getRepository(DocumentRemovalEntity)
          .existsBy({ organizationId, documentId: policyVersionId });
        const index = await db.query<{ ready: boolean }>(
          `SELECT EXISTS (SELECT 1 FROM underwriting.policy_embedding_runs e JOIN underwriting.policy_chunk_runs r ON r.organization_id=e.organization_id AND r.id=e.chunk_run_id WHERE e.organization_id=$1 AND r.policy_version_id=$2 AND e.status='EMBEDDED' AND r.status='CHUNKED' AND e.acceptance_id=(SELECT a.id FROM underwriting.policy_chunk_acceptances a JOIN underwriting.policy_chunk_runs ar ON ar.organization_id=a.organization_id AND ar.id=a.chunk_run_id WHERE a.organization_id=$1 AND ar.document_id=r.document_id ORDER BY a.created_at DESC,a.id DESC LIMIT 1)) AS ready`,
          [organizationId, policyVersionId],
        );
        const roleAllowed = ["owner", "admin", "reviewer"].includes(actor.role);
        const blocking =
          Boolean(metadata && metadata.status !== MetadataStatus.READY) ||
          !index.rows[0]?.ready ||
          removed;
        const canApprove =
          roleAllowed &&
          policy.status === PolicyStatus.DRAFT &&
          !blocking &&
          (allowSelfPolicyApproval || policy.createdBy !== actor.subject);
        const actions = ["view_details", "view_original"];
        if (roleAllowed && !removed) {
          if (canApprove) actions.push("approve");
          if (
            [PolicyStatus.DRAFT, PolicyStatus.CORRECTION_REQUESTED].includes(
              policy.status as PolicyStatus,
            )
          )
            actions.push("reject");
          if (policy.status === PolicyStatus.DRAFT && metadata)
            actions.push("request_correction");
          if (policy.status === PolicyStatus.APPROVED) actions.push("retire");
        }
        if (
          !removed &&
          ["owner", "admin"].includes(actor.role) &&
          ["FAILED", "REVIEW_REQUIRED"].includes(metadata?.status ?? "")
        )
          actions.push("retry_processing");
        let comparison = null;
        if (previous) {
          const latest = await manager
            .getRepository(PolicyChunkRunEntity)
            .find({
              where: {
                organizationId,
                policyVersionId,
                status: ChunkRunStatus.CHUNKED,
              },
              order: { createdAt: "DESC" },
              take: 1,
            });
          const older = await manager.getRepository(PolicyChunkRunEntity).find({
            where: {
              organizationId,
              policyVersionId: previous.id,
              status: ChunkRunStatus.CHUNKED,
            },
            order: { createdAt: "DESC" },
            take: 1,
          });
          const currentChunks = latest[0]
            ? await manager
                .getRepository(PolicyDocumentChunkEntity)
                .findBy({ organizationId, runId: latest[0].id })
            : [];
          const previousChunks = older[0]
            ? await manager
                .getRepository(PolicyDocumentChunkEntity)
                .findBy({ organizationId, runId: older[0].id })
            : [];
          const currentHashes = new Set(
            currentChunks.map((chunk) => chunk.contentSha256),
          );
          const previousHashes = new Set(
            previousChunks.map((chunk) => chunk.contentSha256),
          );
          const added = currentChunks.filter(
            (chunk) => !previousHashes.has(chunk.contentSha256),
          );
          const removedChunks = previousChunks.filter(
            (chunk) => !currentHashes.has(chunk.contentSha256),
          );
          comparison = {
            previous,
            complete: Boolean(latest[0] && older[0]),
            metadata: [
              "title",
              "version",
              "productCode",
              "effectiveFrom",
              "effectiveTo",
            ]
              .map((field) => ({
                field,
                previous: previous[field as keyof PolicyVersionEntity],
                current: policy[field as keyof PolicyVersionEntity],
              }))
              .filter((field) => field.previous !== field.current),
            addedCount: added.length,
            removedCount: removedChunks.length,
            changedClauses: [
              ...added.slice(0, 20).map((chunk) => ({
                change: "added",
                clause: chunk.clauseReference,
                page: chunk.pageStart,
                text: chunk.text.slice(0, 1000),
              })),
              ...removedChunks.slice(0, 20).map((chunk) => ({
                change: "removed",
                clause: chunk.clauseReference,
                page: chunk.pageStart,
                text: chunk.text.slice(0, 1000),
              })),
            ],
          };
        }
        return {
          policy,
          lifecycleStatus: policyDisplayStatus({
            policy,
            versions,
            date: businessDate(),
            metadataStatus: metadata?.status,
            processingStatus: processing.rows[0]?.status,
          }),
          history,
          comparison,
          actions,
          blocking,
          approvalMode: allowSelfPolicyApproval
            ? "shared_operator"
            : "independent",
          operatorVerified: false,
          indexReady: Boolean(index.rows[0]?.ready),
        };
      },
    });
    return result;
  };
  const transition = async ({
    identity,
    organizationId,
    policyVersionId,
    action,
    effectiveFrom,
    effectiveTo,
    reason,
    requestKey,
    expectedMetadataRevision,
  }: PolicySourceTransition) => {
    const result = await tenants.authorized({
      identity,
      organizationId,
      allowed: ["owner", "admin", "reviewer"],
      run: async (db, actor) => {
        const manager = requireEntityManager(db);
        const repository = manager.getRepository(PolicyVersionEntity);
        const seed = await repository.findOneBy({
          organizationId,
          id: policyVersionId,
        });
        if (!seed)
          throwError(404, "POLICY_NOT_FOUND", "Policy version not found");
        await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
          `${organizationId}:policy:${seed.policyKey}`,
        ]);
        const policy = await repository.findOneOrFail({
          where: { organizationId, id: policyVersionId },
          lock: { mode: "pessimistic_write" },
        });
        const removed = await manager
          .getRepository(DocumentRemovalEntity)
          .existsBy({ organizationId, documentId: policyVersionId });
        if (removed)
          throwError(
            410,
            "POLICY_REMOVED",
            "This policy was removed from active management",
          );
        const requestHash = createHash("sha256")
          .update(
            JSON.stringify({
              action,
              effectiveFrom: effectiveFrom ?? null,
              effectiveTo: effectiveTo ?? null,
              reason,
              expectedMetadataRevision: expectedMetadataRevision ?? null,
            }),
          )
          .digest("hex");
        const operationKey = requestKey ?? requestHash;
        const replay = await manager
          .getRepository(AuditEntity)
          .createQueryBuilder("audit")
          .where(
            "audit.organizationId=:organizationId AND audit.resourceId=:policyVersionId AND audit.details->>'requestKey'=:operationKey",
            { organizationId, policyVersionId, operationKey },
          )
          .getOne();
        if (replay) {
          if (
            (replay.details as { requestHash?: string }).requestHash !==
            requestHash
          )
            throwError(409, CONFLICT.code, CONFLICT.message);
          return policy;
        }
        const beforeStatus = policy.status;
        let supersedesVersionId: string | null = null;
        if (action === PolicyAction.APPROVE) {
          if (
            policy.status !== PolicyStatus.DRAFT ||
            (!allowSelfPolicyApproval && policy.createdBy === actor.subject) ||
            !effectiveFrom ||
            (effectiveTo && effectiveTo < effectiveFrom)
          )
            throwError(409, CONFLICT.code, CONFLICT.message);
          const document = await manager
            .getRepository(DocumentEntity)
            .findOneBy({ organizationId, id: policyVersionId });
          const metadata = await manager
            .getRepository(PolicyMetadataEntity)
            .findOneBy({ organizationId, documentId: policyVersionId });
          if (
            expectedMetadataRevision !== undefined &&
            metadata?.revision !== expectedMetadataRevision
          )
            throwError(
              409,
              "POLICY_METADATA_CHANGED",
              "Policy metadata changed; refresh and review the latest extracted information",
            );
          if (
            document?.uploadFirst &&
            metadata?.status !== MetadataStatus.READY
          )
            throwError(422, REVIEW.code, REVIEW.message);
          const sources = await manager
            .getRepository(PolicyChunkRunEntity)
            .createQueryBuilder("run")
            .innerJoin(
              PolicyChunkAcceptanceEntity,
              "acceptance",
              "acceptance.organization_id=run.organization_id AND acceptance.chunk_run_id=run.id",
            )
            .innerJoin(
              PolicyEmbeddingRunEntity,
              "embedding",
              "embedding.organization_id=run.organization_id AND embedding.chunk_run_id=run.id AND embedding.acceptance_id=acceptance.id AND embedding.status='EMBEDDED'",
            )
            .where(
              "run.organization_id=:organizationId AND run.policy_version_id=:policyVersionId AND run.status=:status",
              {
                organizationId,
                policyVersionId,
                status: ChunkRunStatus.CHUNKED,
              },
            )
            .andWhere(
              "acceptance.id=(SELECT a.id FROM underwriting.policy_chunk_acceptances a JOIN underwriting.policy_chunk_runs ar ON ar.organization_id=a.organization_id AND ar.id=a.chunk_run_id WHERE a.organization_id=:organizationId AND ar.document_id=:policyVersionId ORDER BY a.created_at DESC,a.id DESC LIMIT 1)",
              { organizationId, policyVersionId },
            )
            .getCount();
          if (!sources) throwError(422, REVIEW.code, REVIEW.message);
          const approved = await repository.find({
            where: {
              organizationId,
              policyKey: policy.policyKey,
              status: PolicyStatus.APPROVED,
            },
            order: { effectiveFrom: "DESC" },
          });
          const latest = approved.find((version) =>
            versionProducts(version).some((code) =>
              versionProducts(policy).includes(code),
            ),
          );
          if (
            latest &&
            (!latest.effectiveFrom || effectiveFrom <= latest.effectiveFrom)
          )
            throwError(409, OVERLAP.code, OVERLAP.message);
          if (
            latest &&
            (!latest.effectiveTo || latest.effectiveTo >= effectiveFrom)
          )
            supersedesVersionId = latest.id;
          await db.query(
            "SELECT set_config('app.policy_approval_mode',$1,true)",
            [allowSelfPolicyApproval ? "shared_operator" : "independent"],
          );
          await repository.update(
            { organizationId, id: policyVersionId },
            {
              status: PolicyStatus.APPROVED,
              effectiveFrom,
              effectiveTo: effectiveTo ?? null,
              approvedBy: actor.subject,
              approvedAt: new Date(),
              supersedesVersionId,
            },
          );
        } else if (action === PolicyAction.RETIRE) {
          if (policy.status !== PolicyStatus.APPROVED)
            throwError(409, CONFLICT.code, CONFLICT.message);
          await repository.update(
            { organizationId, id: policyVersionId },
            { status: PolicyStatus.RETIRED, retiredAt: new Date() },
          );
        } else if (action === PolicyAction.REJECT) {
          if (
            ![PolicyStatus.DRAFT, PolicyStatus.CORRECTION_REQUESTED].includes(
              policy.status as PolicyStatus,
            )
          )
            throwError(409, CONFLICT.code, CONFLICT.message);
          await repository.update(
            { organizationId, id: policyVersionId },
            { status: PolicyStatus.REJECTED },
          );
        } else if (action === PolicyAction.REQUEST_CORRECTION) {
          const metadata = await manager
            .getRepository(PolicyMetadataEntity)
            .findOneBy({ organizationId, documentId: policyVersionId });
          if (!metadata || policy.status !== PolicyStatus.DRAFT)
            throwError(409, CONFLICT.code, CONFLICT.message);
          await repository.update(
            { organizationId, id: policyVersionId },
            { status: PolicyStatus.CORRECTION_REQUESTED },
          );
        } else
          throwError(400, "INVALID_POLICY_TRANSITION", "Unknown policy action");
        const updated = await repository.findOneByOrFail({
          organizationId,
          id: policyVersionId,
        });
        await recordAuditEvent({
          db,
          actor,
          action: `policy.${action}`,
          resourceId: policyVersionId,
          details: {
            policyVersionId,
            requestKey: operationKey,
            requestHash,
            previousStatus: beforeStatus,
            resultingStatus: updated.status,
            reason,
            effectiveFrom: updated.effectiveFrom,
            effectiveTo: updated.effectiveTo,
            supersedesVersionId,
            approvalMode: allowSelfPolicyApproval
              ? "shared_operator"
              : "independent",
            operatorVerified: false,
          },
        });
        return updated;
      },
    });
    return result;
  };
  return { details, transition };
};
export default createPolicyGovernanceRepository;
