import { createHash } from "node:crypto";

import { v4 as uuid, v5 as stableUUID } from "uuid";

import { ChunkRunStatus } from "@constants/chunking.constants";
import { RuleSetStatus as Status } from "@constants/policy-rules.constants";
import { ruleSetSchema } from "@models/policy-rules.model";
import { PolicyRuleSetEntity } from "@src/entities/policyRuleSet.entity";
import { PolicyRuleEvaluationEntity } from "@src/entities/policyRuleEvaluation.entity";
import { DOCUMENT_ERRORS } from "@constants/upload-document.constants";
import { DocumentRemovalEntity } from "@src/entities/documentRemoval.entity";
import { PolicyVersionEntity } from "@src/entities/policyVersion.entity";
import { PolicyDocumentChunkEntity } from "@src/entities/policyDocumentChunk.entity";
import { PolicyChunkRunEntity } from "@src/entities/policyChunkRun.entity";
import { PolicyChunkAcceptanceEntity } from "@src/entities/policyChunkAcceptance.entity";
import { UnderwritingAssessmentEntity } from "@src/entities/underwritingAssessment.entity";
import { FinancialMetricRunEntity } from "@src/entities/financialMetricRun.entity";
import createTenantService from "@services/tenant.service";
import { recordAuditEvent } from "@repositories/audit.repository";
import type {
  PolicySourceTransition,
  PolicyRulesDependencies,
  RuleSetCreation,
  RuleSetTransition,
  RuleEvaluationInput,
  RuleSetSelection,
  RuleSource,
} from "@src/types/policy-rules.types";
import type { AssessmentSelectionInput } from "@src/types/underwriting-assessment.types";
import { requireEntityManager } from "@utils/entity-manager";
import evaluatePolicyRules from "@utils/policy-rule-evaluator";
import { throwError } from "@utils/throw-error";

const createPolicyRulesRepository = ({
  database,
  allowSelfPolicyApproval = false,
}: PolicyRulesDependencies) => {
  const tenants = createTenantService(database);
  const create = async ({
    identity,
    organizationId,
    policyVersionId,
    definition,
    requestKey,
  }: RuleSetCreation) => {
    const parsed = ruleSetSchema.parse(definition);
    const result = await tenants.authorized({
      identity,
      organizationId,
      allowed: ["owner", "admin", "analyst"],
      run: async (db, actor) => {
        const manager = requireEntityManager(db);
        const repository = manager.getRepository(PolicyRuleSetEntity);
        const id = stableUUID(
          `rules:${identity.subject}:${requestKey}`,
          organizationId,
        );
        const requestHash = createHash("sha256")
          .update(JSON.stringify({ policyVersionId, definition: parsed }))
          .digest("hex");
        await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
          `${organizationId}:${id}`,
        ]);
        const existing = await repository.findOneBy({ organizationId, id });
        if (existing) {
          if (existing.requestHash !== requestHash)
            throwError(
              409,
              "RULE_REQUEST_CONFLICT",
              "Request key belongs to another rule definition",
            );
          return existing;
        }
        const sources: RuleSource[] = [];
        for (const rule of parsed.rules) {
          const chunk = await manager
            .getRepository(PolicyDocumentChunkEntity)
            .findOneBy({ organizationId, id: rule.source.chunkId });
          if (!chunk || !chunk.text.includes(rule.source.quote))
            throwError(
              422,
              "INVALID_RULE_SOURCE",
              "Rule quote must match an accepted policy chunk",
            );
          const source = await manager
            .getRepository(PolicyChunkRunEntity)
            .findOneBy({
              organizationId,
              id: chunk.runId,
              policyVersionId,
              status: ChunkRunStatus.CHUNKED,
            });
          const accepted = await manager
            .getRepository(PolicyChunkAcceptanceEntity)
            .findOneBy({ organizationId, chunkRunId: chunk.runId });
          if (!source || !accepted)
            throwError(
              422,
              "INVALID_RULE_SOURCE",
              "Rule source must belong to the selected accepted policy version",
            );
          sources.push({
            ruleId: rule.id,
            chunkId: chunk.id,
            documentId: source.documentId,
            chunkRunId: source.id,
            policyVersionId,
            pageStart: chunk.pageStart,
            pageEnd: chunk.pageEnd,
            sectionPath: chunk.sectionPath,
            clauseReference: chunk.clauseReference,
            quote: rule.source.quote,
          });
        }
        await repository.insert({
          organizationId,
          id,
          policyVersionId,
          version: parsed.version,
          definition: parsed,
          sources,
          createdBy: actor.subject,
          requestHash,
        });
        await recordAuditEvent({
          db,
          actor,
          action: "policy_rules.candidate_created",
          resourceId: id,
          details: { policyVersionId, version: parsed.version },
        });
        const record = await repository.findOneByOrFail({ organizationId, id });
        return record;
      },
    });
    return result;
  };
  const list = async ({
    identity,
    organizationId,
    policyVersionId,
  }: Omit<RuleSetSelection, "ruleSetId">) => {
    const result = await tenants.authorized({
      identity,
      organizationId,
      allowed: ["owner", "admin", "analyst", "reviewer"],
      run: async (db) => {
        const ruleSets = await requireEntityManager(db)
          .getRepository(PolicyRuleSetEntity)
          .find({
            where: { organizationId, policyVersionId },
            order: { createdAt: "DESC", id: "DESC" },
            take: 50,
          });
        return { ruleSets };
      },
    });
    return result;
  };
  const transition = async ({
    identity,
    organizationId,
    policyVersionId,
    ruleSetId,
    action,
    reason,
  }: RuleSetTransition) => {
    const result = await tenants.authorized({
      identity,
      organizationId,
      allowed:
        action === "activate"
          ? ["owner", "admin"]
          : ["owner", "admin", "reviewer"],
      run: async (db, actor) => {
        await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
          `${organizationId}:${policyVersionId}:active-rules`,
        ]);
        const manager = requireEntityManager(db);
        const repository = manager.getRepository(PolicyRuleSetEntity);
        const record = await repository.findOne({
          where: { organizationId, id: ruleSetId, policyVersionId },
          lock: { mode: "pessimistic_write" },
        });
        const policy = await manager
          .getRepository(PolicyVersionEntity)
          .findOneBy({
            organizationId,
            id: policyVersionId,
            status: "approved",
          });
        if (!record || !policy)
          throwError(
            422,
            "RULE_SET_UNAVAILABLE",
            "An approved source policy and rule set are required",
          );
        if (action === "review") {
          if (
            record.status !== Status.CANDIDATE ||
            record.createdBy === actor.subject
          )
            throwError(
              409,
              "RULE_REVIEW_CONFLICT",
              "An independent reviewer must review a candidate rule set",
            );
          await repository.update(
            { organizationId, id: ruleSetId },
            {
              status: Status.REVIEWED,
              reviewedBy: actor.subject,
              reviewedAt: new Date(),
            },
          );
        } else {
          if (record.status !== Status.REVIEWED || !record.reviewedBy)
            throwError(
              409,
              "RULE_ACTIVATION_CONFLICT",
              "Only a reviewed rule set can become active",
            );
          await repository.update(
            { organizationId, policyVersionId, status: Status.ACTIVE },
            { status: Status.RETIRED },
          );
          await repository.update(
            { organizationId, id: ruleSetId },
            {
              status: Status.ACTIVE,
              activatedBy: actor.subject,
              activatedAt: new Date(),
            },
          );
        }
        await recordAuditEvent({
          db,
          actor,
          action: `policy_rules.${action}`,
          resourceId: ruleSetId,
          details: { policyVersionId, reason },
        });
        const updated = await repository.findOneByOrFail({
          organizationId,
          id: ruleSetId,
        });
        return updated;
      },
    });
    return result;
  };
  const evaluate = async ({
    identity,
    organizationId,
    id,
    assessmentId,
    ruleSetId,
  }: RuleEvaluationInput) => {
    const result = await tenants.authorized({
      identity,
      organizationId,
      allowed: ["owner", "admin", "analyst", "reviewer"],
      run: async (db, actor) => {
        const manager = requireEntityManager(db);
        const assessment = await manager
          .getRepository(UnderwritingAssessmentEntity)
          .findOneBy({ organizationId, id: assessmentId, applicationId: id });
        if (!assessment)
          throwError(404, "ASSESSMENT_NOT_FOUND", "Assessment not found");
        const policy = await manager
          .getRepository(PolicyVersionEntity)
          .findOneBy({
            organizationId,
            id: assessment.policyVersionId,
            status: "approved",
          });
        const ruleSet = await manager
          .getRepository(PolicyRuleSetEntity)
          .findOne({
            where: {
              organizationId,
              policyVersionId: assessment.policyVersionId,
              status: Status.ACTIVE,
              ...(ruleSetId ? { id: ruleSetId } : {}),
            },
          });
        if (ruleSetId && !ruleSet)
          throwError(
            422,
            "RULE_SET_UNAVAILABLE",
            "Requested rule set is not active for this policy version",
          );
        const metric = assessment.metricRunId
          ? await manager.getRepository(FinancialMetricRunEntity).findOneBy({
              organizationId,
              id: assessment.metricRunId,
              applicationId: id,
              applicationRevision: assessment.applicationRevision,
            })
          : null;
        const eligible =
          policy &&
          policy.effectiveFrom &&
          policy.effectiveFrom <= assessment.assessmentDate &&
          (!policy.effectiveTo ||
            policy.effectiveTo >= assessment.assessmentDate);
        const computed =
          eligible && ruleSet
            ? evaluatePolicyRules({
                definition: ruleSetSchema.parse(ruleSet.definition),
                metrics: metric?.result.metrics ?? [],
              })
            : null;
        const evaluationId = uuid();
        await manager.getRepository(PolicyRuleEvaluationEntity).insert({
          organizationId,
          id: evaluationId,
          assessmentId,
          ruleSetId: ruleSet?.id ?? null,
          metricRunId: metric?.id ?? null,
          result: computed,
          createdBy: actor.subject,
        });
        await recordAuditEvent({
          db,
          actor,
          action: "policy_rules.evaluated",
          resourceId: evaluationId,
          details: { assessmentId, ruleSetId: ruleSet?.id ?? null },
        });
        return {
          id: evaluationId,
          assessmentId,
          policyVersionId: assessment.policyVersionId,
          ruleSetId: ruleSet?.id ?? null,
          ruleSetVersion: ruleSet?.version ?? null,
          result: computed ?? {
            status: "not_configured",
            score: null,
            finalLendingDecision: null,
          },
        };
      },
    });
    return result;
  };
  const evaluations = async ({
    identity,
    organizationId,
    id,
    assessmentId,
  }: AssessmentSelectionInput) => {
    const result = await tenants.authorized({
      identity,
      organizationId,
      allowed: ["owner", "admin", "analyst", "reviewer"],
      run: async (db) => {
        const manager = requireEntityManager(db);
        const assessment = await manager
          .getRepository(UnderwritingAssessmentEntity)
          .findOneBy({ organizationId, id: assessmentId, applicationId: id });
        if (!assessment)
          throwError(404, "ASSESSMENT_NOT_FOUND", "Assessment not found");
        const rows = await manager
          .getRepository(PolicyRuleEvaluationEntity)
          .find({
            where: { organizationId, assessmentId },
            order: { createdAt: "DESC", id: "DESC" },
            take: 20,
          });
        return { evaluations: rows };
      },
    });
    return result;
  };
  const transitionPolicy = async ({
    identity,
    organizationId,
    policyVersionId,
    action,
    effectiveFrom,
    effectiveTo,
    reason,
  }: PolicySourceTransition) => {
    const result = await tenants.authorized({
      identity,
      organizationId,
      allowed: ["owner", "admin", "reviewer"],
      run: async (db, actor) => {
        const manager = requireEntityManager(db);
        if (
          await manager
            .getRepository(DocumentRemovalEntity)
            .existsBy({ organizationId, documentId: policyVersionId })
        ) {
          const { POLICY_REMOVED } = DOCUMENT_ERRORS;
          const { code, message } = POLICY_REMOVED;
          throwError(410, code, message);
        }
        const repository = manager.getRepository(PolicyVersionEntity);
        const policy = await repository.findOne({
          where: { organizationId, id: policyVersionId },
          lock: { mode: "pessimistic_write" },
        });
        if (!policy)
          throwError(404, "POLICY_NOT_FOUND", "Policy version not found");
        if (action === "approve") {
          if (
            policy.status !== "draft" ||
            (!allowSelfPolicyApproval && policy.createdBy === actor.subject) ||
            !effectiveFrom ||
            (effectiveTo && effectiveTo < effectiveFrom)
          )
            throwError(
              409,
              "POLICY_APPROVAL_CONFLICT",
              allowSelfPolicyApproval
                ? "A draft policy and valid effective dates are required"
                : "An independent reviewer and valid dates are required to approve a draft policy",
            );
          const sources = await manager
            .getRepository(PolicyChunkRunEntity)
            .createQueryBuilder("run")
            .innerJoin(
              PolicyChunkAcceptanceEntity,
              "acceptance",
              "acceptance.organization_id=run.organization_id AND acceptance.chunk_run_id=run.id",
            )
            .where(
              "run.organization_id=:organizationId AND run.policy_version_id=:policyVersionId AND run.status=:status",
              {
                organizationId,
                policyVersionId,
                status: ChunkRunStatus.CHUNKED,
              },
            )
            .getCount();
          if (!sources)
            throwError(
              422,
              "POLICY_SOURCE_UNACCEPTED",
              "Policy approval requires accepted completed source chunks",
            );
          await db.query(
            "SELECT set_config('app.policy_approval_mode', $1, true)",
            [allowSelfPolicyApproval ? "shared_operator" : "independent"],
          );
          await repository.update(
            { organizationId, id: policyVersionId },
            {
              status: "approved",
              effectiveFrom,
              effectiveTo: effectiveTo ?? null,
              approvedBy: actor.subject,
              approvedAt: new Date(),
            },
          );
        } else {
          if (policy.status !== "approved")
            throwError(
              409,
              "POLICY_RETIREMENT_CONFLICT",
              "Only an approved policy version can be retired",
            );
          await repository.update(
            { organizationId, id: policyVersionId },
            { status: "retired" },
          );
        }
        await recordAuditEvent({
          db,
          actor,
          action: `policy.${action}`,
          resourceId: policyVersionId,
          details: {
            reason,
            approvalMode: allowSelfPolicyApproval
              ? "shared_operator"
              : "independent",
            operatorVerified: false,
            effectiveFrom: effectiveFrom ?? null,
            effectiveTo: effectiveTo ?? null,
          },
        });
        const updated = await repository.findOneByOrFail({
          organizationId,
          id: policyVersionId,
        });
        return updated;
      },
    });
    return result;
  };
  return { create, list, transition, evaluate, evaluations, transitionPolicy };
};
export default createPolicyRulesRepository;
