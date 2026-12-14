import { createHash } from "node:crypto";

import { LessThan, In } from "typeorm";
import { v5 as uuid } from "uuid";

import {
  ReviewAction as Action,
  ReviewState as State,
} from "@constants/review.constants";
import { ReviewEventEntity } from "@src/entities/reviewEvent.entity";
import { UnderwritingAssessmentEntity } from "@src/entities/underwritingAssessment.entity";
import { ApplicationEntity } from "@src/entities/application.entity";
import { FinancialMetricRunEntity } from "@src/entities/financialMetricRun.entity";
import { PolicyVersionEntity } from "@src/entities/policyVersion.entity";
import { PolicyRuleEvaluationEntity } from "@src/entities/policyRuleEvaluation.entity";
import { PolicyRuleSetEntity } from "@src/entities/policyRuleSet.entity";
import createTenantService from "@services/tenant.service";
import { recordAuditEvent } from "@repositories/audit.repository";
import type {
  ReviewDependencies,
  ReviewActionInput,
  ReviewSnapshotInput,
  ReviewHistoryInput,
} from "@src/types/review.types";
import type { AssessmentSelectionInput } from "@src/types/underwriting-assessment.types";
import { requireEntityManager } from "@utils/entity-manager";
import { throwError } from "@utils/throw-error";

export const readReviewSnapshot = async ({
  manager,
  organizationId,
  applicationId,
  assessmentId,
}: ReviewSnapshotInput) => {
  const assessment = await manager
    .getRepository(UnderwritingAssessmentEntity)
    .findOneBy({ organizationId, id: assessmentId, applicationId });
  const application = await manager.getRepository(ApplicationEntity).findOne({
    where: { organizationId, id: applicationId },
    lock: { mode: "pessimistic_read" },
  });
  if (!assessment || !application)
    throwError(404, "ASSESSMENT_NOT_FOUND", "Assessment not found");
  const policy = await manager.getRepository(PolicyVersionEntity).findOne({
    where: { organizationId, id: assessment.policyVersionId },
    lock: { mode: "pessimistic_read" },
  });
  const metric = assessment.metricRunId
    ? await manager.getRepository(FinancialMetricRunEntity).findOneBy({
        organizationId,
        id: assessment.metricRunId,
        applicationId,
        applicationRevision: assessment.applicationRevision,
      })
    : null;
  const evaluation = await manager
    .getRepository(PolicyRuleEvaluationEntity)
    .findOne({
      where: { organizationId, assessmentId },
      order: { createdAt: "DESC", id: "DESC" },
    });
  const ruleSet = evaluation?.ruleSetId
    ? await manager
        .getRepository(PolicyRuleSetEntity)
        .findOneBy({ organizationId, id: evaluation.ruleSetId })
    : null;
  const latest = await manager.getRepository(ReviewEventEntity).findOne({
    where: { organizationId, assessmentId },
    order: { revision: "DESC" },
  });
  const decision = await manager.getRepository(ReviewEventEntity).findOne({
    where: {
      organizationId,
      assessmentId,
      action: In([Action.APPROVE, Action.REJECT]),
    },
    order: { revision: "DESC" },
  });
  const warnings: string[] = [];
  if (application.revision !== assessment.applicationRevision)
    warnings.push("STALE_APPLICATION");
  if (
    Object.values(assessment.agents).some(
      (agent) => agent.status !== "completed",
    )
  )
    warnings.push("INCOMPLETE_INVESTIGATIONS");
  if (
    Object.values(assessment.agents).some((agent) =>
      agent.result?.findings.some(
        (finding) => finding.category === "evidence_gap",
      ),
    )
  )
    warnings.push("EVIDENCE_GAPS");
  if (!metric) warnings.push("VERIFIED_METRICS_MISSING");
  if (!evaluation?.result || evaluation.result.status !== "evaluated")
    warnings.push("SCORING_UNCONFIGURED_OR_INCOMPLETE");
  if (!policy || policy.status !== "approved")
    warnings.push("POLICY_NOT_APPROVED");
  const agents = Object.fromEntries(
    Object.entries(assessment.agents).map(([name, { token, ...agent }]) => {
      void token;
      return [name, agent];
    }),
  );
  const {
    requestHash,
    agents: internalAgents,
    ...publicAssessment
  } = assessment;
  void requestHash;
  void internalAgents;
  return {
    assessment: { ...publicAssessment, agents },
    application,
    policy,
    metric,
    evaluation,
    ruleSet,
    review: {
      state: latest?.stateAfter ?? State.OPEN,
      revision: latest?.revision ?? 0,
      latest,
      decision,
    },
    warnings,
  };
};
const createReviewRepository = ({ database }: ReviewDependencies) => {
  const sessions = createTenantService(database);
  const read = async ({
    identity,
    organizationId,
    id,
    assessmentId,
  }: AssessmentSelectionInput) => {
    const result = await sessions.authorized({
      identity,
      organizationId,
      allowed: ["owner", "admin", "analyst", "reviewer"],
      run: async (db) => {
        const snapshot = await readReviewSnapshot({
          manager: requireEntityManager(db),
          organizationId,
          applicationId: id,
          assessmentId,
        });
        return snapshot;
      },
    });
    return result;
  };
  const history = async ({
    identity,
    organizationId,
    id,
    assessmentId,
    beforeRevision,
  }: ReviewHistoryInput) => {
    const result = await sessions.authorized({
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
        const rows = await manager.getRepository(ReviewEventEntity).find({
          where: {
            organizationId,
            assessmentId,
            ...(beforeRevision ? { revision: LessThan(beforeRevision) } : {}),
          },
          order: { revision: "DESC" },
          take: 101,
        });
        const events = rows.slice(0, 100);
        return {
          events,
          nextCursor:
            rows.length > 100 ? (events.at(-1)?.revision ?? null) : null,
        };
      },
    });
    return result;
  };
  const act = async ({
    identity,
    organizationId,
    id,
    assessmentId,
    action,
    reason,
    expectedRevision,
    acknowledgeLimitations,
    requestKey,
  }: ReviewActionInput) => {
    const final = [Action.APPROVE, Action.REJECT].includes(action);
    const result = await sessions.authorized({
      identity,
      organizationId,
      allowed: final
        ? ["owner", "admin", "reviewer"]
        : ["owner", "admin", "analyst", "reviewer"],
      run: async (db, actor) => {
        await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
          `${organizationId}:${assessmentId}:review`,
        ]);
        const manager = requireEntityManager(db);
        const repository = manager.getRepository(ReviewEventEntity);
        const eventId = uuid(
          `review:${identity.subject}:${requestKey}`,
          organizationId,
        );
        const hash = createHash("sha256")
          .update(
            JSON.stringify({
              id,
              assessmentId,
              action,
              reason,
              expectedRevision,
              acknowledgeLimitations,
            }),
          )
          .digest("hex");
        const existing = await repository.findOneBy({
          organizationId,
          id: eventId,
        });
        if (existing) {
          if (existing.requestHash !== hash)
            throwError(
              409,
              "REVIEW_REQUEST_CONFLICT",
              "Request key belongs to a different review action",
            );
          return existing;
        }
        const snapshot = await readReviewSnapshot({
          manager,
          organizationId,
          applicationId: id,
          assessmentId,
        });
        if (snapshot.review.revision !== expectedRevision)
          throwError(
            409,
            "REVIEW_REVISION_CONFLICT",
            "Review changed; reload before submitting",
          );
        const previous = snapshot.review.state;
        if (
          [State.APPROVED, State.REJECTED].includes(previous) &&
          action !== Action.NOTE
        )
          throwError(
            409,
            "REVIEW_FINALIZED",
            "Final human outcomes cannot be overwritten",
          );
        let state = previous;
        if (action === Action.SUBMIT) {
          if (
            previous !== State.OPEN ||
            !["completed", "partial_failure"].includes(
              snapshot.assessment.status,
            ) ||
            snapshot.warnings.includes("STALE_APPLICATION")
          )
            throwError(
              409,
              "REVIEW_NOT_READY",
              "Submit a settled assessment for the current application revision",
            );
          state = State.SUBMITTED;
        } else if (action === Action.REQUEST_EVIDENCE) {
          if (![State.OPEN, State.SUBMITTED].includes(previous))
            throwError(
              409,
              "REVIEW_TRANSITION_INVALID",
              "Evidence was already requested",
            );
          state = State.NEEDS_EVIDENCE;
        } else if (final) {
          if (
            previous !== State.SUBMITTED ||
            snapshot.warnings.includes("STALE_APPLICATION") ||
            snapshot.warnings.includes("POLICY_NOT_APPROVED")
          )
            throwError(
              409,
              "REVIEW_NOT_READY",
              "A current submitted assessment and approved source policy are required",
            );
          if (snapshot.warnings.length && !acknowledgeLimitations)
            throwError(
              422,
              "REVIEW_LIMITATIONS_UNACKNOWLEDGED",
              "Explicitly acknowledge the recorded limitations before a human decision",
            );
          state = action === Action.APPROVE ? State.APPROVED : State.REJECTED;
        }
        await repository.insert({
          organizationId,
          id: eventId,
          assessmentId,
          revision: expectedRevision + 1,
          action,
          stateAfter: state,
          reason,
          actorSubject: actor.subject,
          requestHash: hash,
          warnings: snapshot.warnings,
          acknowledgedLimitations: acknowledgeLimitations,
          applicationRevision: snapshot.assessment.applicationRevision,
          metricRunId: snapshot.metric?.id ?? null,
          ruleEvaluationId: snapshot.evaluation?.id ?? null,
        });
        await recordAuditEvent({
          db,
          actor,
          action: `review.${action}`,
          resourceId: eventId,
          details: { assessmentId, revision: expectedRevision + 1, state },
        });
        const event = await repository.findOneByOrFail({
          organizationId,
          id: eventId,
        });
        return event;
      },
    });
    return result;
  };
  return { read, history, act };
};
export default createReviewRepository;
