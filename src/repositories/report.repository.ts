import { v5 as uuid } from "uuid";

import { REPORT_FORMAT, ReportStatus } from "@constants/report.constants";
import { ReviewState } from "@constants/review.constants";
import { AssessmentReportEntity } from "@src/entities/assessmentReport.entity";
import { FinancialMetricRunEntity } from "@src/entities/financialMetricRun.entity";
import { PolicyRuleEvaluationEntity } from "@src/entities/policyRuleEvaluation.entity";
import { PolicyRuleSetEntity } from "@src/entities/policyRuleSet.entity";
import { readReviewSnapshot } from "@repositories/review.repository";
import { recordAuditEvent } from "@repositories/audit.repository";
import createTenantService from "@services/tenant.service";
import type {
  ReportDependencies,
  ReportPreparedInput,
  ReportSelection,
  ReportSnapshot,
} from "@src/types/report.types";
import type { AssessmentSelectionInput } from "@src/types/underwriting-assessment.types";
import { requireEntityManager } from "@utils/entity-manager";
import { throwError } from "@utils/throw-error";

const createReportRepository = ({
  database,
}: Pick<ReportDependencies, "database">) => {
  const sessions = createTenantService(database);
  const prepare = async ({
    identity,
    organizationId,
    id,
    assessmentId,
    requestKey,
    storageNamespace,
  }: ReportPreparedInput) => {
    const result = await sessions.authorized({
      identity,
      organizationId,
      allowed: ["owner", "admin", "analyst", "reviewer"],
      run: async (db, actor) => {
        await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
          `${organizationId}:${assessmentId}:reports`,
        ]);
        const manager = requireEntityManager(db);
        const repository = manager.getRepository(AssessmentReportEntity);
        const reportId = uuid(
          `report:${identity.subject}:${requestKey}`,
          organizationId,
        );
        const existing = await repository.findOneBy({
          organizationId,
          id: reportId,
        });
        if (existing) {
          if (
            existing.applicationId !== id ||
            existing.assessmentId !== assessmentId
          )
            throwError(
              409,
              "REPORT_REQUEST_CONFLICT",
              "Report request key belongs to a different assessment",
            );
          return existing;
        }
        const source = await readReviewSnapshot({
          manager,
          organizationId,
          applicationId: id,
          assessmentId,
        });
        const decision = source.review.decision;
        if (
          !decision ||
          ![ReviewState.APPROVED, ReviewState.REJECTED].includes(
            source.review.state,
          ) ||
          !source.policy ||
          source.application.revision !== decision.applicationRevision
        )
          throwError(
            409,
            "REPORT_NOT_READY",
            "Reports require a final human review for the current application revision",
          );
        const metric = decision.metricRunId
          ? await manager.getRepository(FinancialMetricRunEntity).findOneBy({
              organizationId,
              id: decision.metricRunId,
              applicationId: id,
            })
          : null;
        const evaluation = decision.ruleEvaluationId
          ? await manager.getRepository(PolicyRuleEvaluationEntity).findOneBy({
              organizationId,
              id: decision.ruleEvaluationId,
              assessmentId,
            })
          : null;
        const ruleSet = evaluation?.ruleSetId
          ? await manager
              .getRepository(PolicyRuleSetEntity)
              .findOneBy({ organizationId, id: evaluation.ruleSetId })
          : null;
        const { application, policy } = source;
        const snapshot: ReportSnapshot = {
          format: REPORT_FORMAT,
          generatedAt: new Date().toISOString(),
          assessmentId,
          applicationRevision: decision.applicationRevision,
          application: {
            id: application.id,
            borrowerName: application.borrowerName,
            borrowerType: application.borrowerType,
            productCode: application.productCode,
            requestedAmountPaise: application.requestedAmountPaise,
            termMonths: application.termMonths,
            purpose: application.purpose,
            currency: application.currency,
          },
          policy: {
            id: policy.id,
            version: policy.version,
            title: policy.title,
            originalSha256: policy.originalSha256,
            effectiveFrom: policy.effectiveFrom,
            effectiveTo: policy.effectiveTo,
          },
          agents: Object.entries(source.assessment.agents).map(
            ([name, agent]) => ({
              name,
              status: agent.status,
              result: agent.result,
              errorCode: agent.errorCode,
            }),
          ),
          metrics: metric?.result ?? null,
          financialInputs: metric?.inputs ?? null,
          scoring: evaluation?.result ?? null,
          ruleSet: ruleSet
            ? {
                id: ruleSet.id,
                version: ruleSet.version,
                definition: ruleSet.definition,
                sources: ruleSet.sources,
              }
            : null,
          humanReview: {
            eventId: decision.id,
            action: decision.action,
            reason: decision.reason,
            actor: decision.actorSubject,
            recordedAt: decision.createdAt.toISOString(),
            acknowledgedLimitations: decision.acknowledgedLimitations,
          },
          warnings: decision.warnings,
        };
        const latest = await repository.findOne({
          where: { organizationId, assessmentId },
          order: { version: "DESC" },
        });
        const version = (latest?.version ?? 0) + 1;
        await repository.insert({
          organizationId,
          id: reportId,
          applicationId: id,
          assessmentId,
          reviewEventId: decision.id,
          version,
          snapshot,
          objectKey: `tenants/${organizationId}/reports/${assessmentId}/${reportId}.html`,
          storageNamespace,
          createdBy: actor.subject,
        });
        await recordAuditEvent({
          db,
          actor,
          action: "report.prepared",
          resourceId: reportId,
          details: { assessmentId, reviewEventId: decision.id, version },
        });
        const record = await repository.findOneByOrFail({
          organizationId,
          id: reportId,
        });
        return record;
      },
    });
    return result;
  };
  const find = async ({
    identity,
    organizationId,
    id,
    assessmentId,
    reportId,
  }: ReportSelection) => {
    const result = await sessions.authorized({
      identity,
      organizationId,
      allowed: ["owner", "admin", "analyst", "reviewer"],
      run: async (db) => {
        const record = await requireEntityManager(db)
          .getRepository(AssessmentReportEntity)
          .findOneBy({
            organizationId,
            id: reportId,
            applicationId: id,
            assessmentId,
          });
        if (!record) throwError(404, "REPORT_NOT_FOUND", "Report not found");
        return record;
      },
    });
    return result;
  };
  const complete = async ({
    identity,
    organizationId,
    id,
    assessmentId,
    reportId,
    sha256,
  }: ReportSelection & { sha256: string }) => {
    await sessions.authorized({
      identity,
      organizationId,
      allowed: ["owner", "admin", "analyst", "reviewer"],
      run: async (db, actor) => {
        const repository = requireEntityManager(db).getRepository(
          AssessmentReportEntity,
        );
        const record = await repository.findOne({
          where: {
            organizationId,
            id: reportId,
            applicationId: id,
            assessmentId,
          },
          lock: { mode: "pessimistic_write" },
        });
        if (!record) throwError(404, "REPORT_NOT_FOUND", "Report not found");
        if (record.status === ReportStatus.READY) {
          if (record.sha256 !== sha256)
            throwError(
              409,
              "REPORT_HASH_CONFLICT",
              "Report artifact hash changed",
            );
          return;
        }
        await repository.update(
          { organizationId, id: reportId },
          { status: ReportStatus.READY, sha256 },
        );
        await recordAuditEvent({
          db,
          actor,
          action: "report.completed",
          resourceId: reportId,
          details: { assessmentId, sha256 },
        });
      },
    });
  };
  const list = async ({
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
        const rows = await requireEntityManager(db)
          .getRepository(AssessmentReportEntity)
          .find({
            where: { organizationId, applicationId: id, assessmentId },
            order: { version: "DESC" },
            take: 50,
          });
        const reports = rows.map(
          ({ id, version, status, sha256, createdAt, reviewEventId }) => ({
            id,
            version,
            status,
            sha256,
            createdAt,
            reviewEventId,
          }),
        );
        return { reports };
      },
    });
    return result;
  };
  return { prepare, find, complete, list };
};
export default createReportRepository;
