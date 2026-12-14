import { createHash } from "node:crypto";

import { v4 as uuid, v5 as stableUUID } from "uuid";

import { AssessmentAgentRole } from "@constants/assessment-tools.constants";
import { UnderwritingAssessmentStatus as Status } from "@constants/underwriting-assessment.constants";
import { UnderwritingAssessmentEntity } from "@src/entities/underwritingAssessment.entity";
import { FinancialMetricRunEntity } from "@src/entities/financialMetricRun.entity";
import { ApplicationEntity } from "@src/entities/application.entity";
import { policyApplicable, versionProducts } from "@utils/policy-applicability";
import { PolicyVersionEntity } from "@src/entities/policyVersion.entity";
import createTenantService from "@services/tenant.service";
import { recordAuditEvent } from "@repositories/audit.repository";
import type { ApplicationSelectionInput } from "@src/types/repository.types";
import type {
  AssessmentRepositoryDependencies,
  AssessmentStartInput,
  AssessmentSelectionInput,
  AssessmentJob,
  AssessmentMutation,
  AssessmentAgentClaimInput,
  AssessmentAgentMutation,
  UnderwritingAgents,
  UnderwritingAgentState,
} from "@src/types/underwriting-assessment.types";
import { requireEntityManager } from "@utils/entity-manager";
import { throwError } from "@utils/throw-error";

const emptyAgent = (): UnderwritingAgentState => ({
  status: "pending",
  token: null,
  result: null,
  errorCode: null,
});
const createUnderwritingAssessmentRepository = ({
  database,
}: AssessmentRepositoryDependencies) => {
  const tenants = createTenantService(database);
  const start = async ({
    identity,
    organizationId,
    id,
    policyVersionId,
    assessmentDate,
    requestKey,
    model,
    retry,
  }: AssessmentStartInput) => {
    const result = await tenants.authorized({
      identity,
      organizationId,
      allowed: ["owner", "admin", "analyst", "reviewer"],
      run: async (db, actor) => {
        const manager = requireEntityManager(db);
        const repository = manager.getRepository(UnderwritingAssessmentEntity);
        const assessmentId = stableUUID(
          `assessment:${identity.subject}:${requestKey}`,
          organizationId,
        );
        const hash = createHash("sha256")
          .update(
            JSON.stringify({
              id,
              policyVersionId,
              assessmentDate,
              retry: retry ?? null,
            }),
          )
          .digest("hex");
        await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
          `${organizationId}:${assessmentId}`,
        ]);
        const existing = await repository.findOneBy({
          organizationId,
          id: assessmentId,
        });
        if (existing) {
          if (existing.requestHash !== hash)
            throwError(
              409,
              "ASSESSMENT_REQUEST_CONFLICT",
              "Request key belongs to another assessment request",
            );
          return { tenantId: organizationId, assessmentId };
        }
        const application = await manager
          .getRepository(ApplicationEntity)
          .findOneBy({ organizationId, id });
        const policy = await manager
          .getRepository(PolicyVersionEntity)
          .findOneBy({
            organizationId,
            id: policyVersionId,
            status: "approved",
          });
        const policyVersions = policy
          ? await manager.getRepository(PolicyVersionEntity).findBy({
              organizationId,
              policyKey: policy.policyKey,
            })
          : [];
        if (
          !application ||
          !policy ||
          !policyApplicable({
            policy,
            versions: policyVersions,
            date: assessmentDate,
            productCode: application.productCode,
          }) ||
          !versionProducts(policy).includes(application.productCode) ||
          !policy.effectiveFrom ||
          policy.effectiveFrom > assessmentDate ||
          (policy.effectiveTo && policy.effectiveTo < assessmentDate)
        )
          throwError(
            422,
            "ASSESSMENT_SOURCE_UNAVAILABLE",
            "An application and approved effective product policy are required",
          );
        const metric = await manager
          .getRepository(FinancialMetricRunEntity)
          .findOne({
            where: {
              organizationId,
              applicationId: id,
              applicationRevision: application.revision,
            },
            order: { createdAt: "DESC", id: "DESC" },
          });
        let metricRunId = metric?.id ?? null;
        const agents = Object.fromEntries(
          Object.values(AssessmentAgentRole).map((role) => [
            role,
            emptyAgent(),
          ]),
        ) as UnderwritingAgents;
        let previousAssessmentId: string | null = null;
        let selectedModel = model;
        if (retry) {
          const previous = await repository.findOneBy({
            organizationId,
            id: retry.assessmentId,
            applicationId: id,
          });
          if (
            !previous ||
            previous.status !== Status.PARTIAL_FAILURE ||
            previous.agents[retry.agent].status !== "failed" ||
            previous.applicationRevision !== application.revision ||
            previous.policyVersionId !== policyVersionId ||
            previous.assessmentDate !== assessmentDate
          )
            throwError(
              409,
              "ASSESSMENT_RETRY_CONFLICT",
              "Retry requires a failed agent and unchanged application/policy context",
            );
          for (const role of Object.values(AssessmentAgentRole))
            agents[role] =
              role === retry.agent
                ? emptyAgent()
                : { ...previous.agents[role] };
          metricRunId = previous.metricRunId;
          previousAssessmentId = previous.id;
          selectedModel = previous.model;
        }
        await repository.insert({
          organizationId,
          id: assessmentId,
          applicationId: id,
          applicationRevision: application.revision,
          policyVersionId,
          assessmentDate,
          requestedBy: identity.subject,
          requestHash: hash,
          model: selectedModel,
          metricRunId,
          agents,
          previousAssessmentId,
        });
        await recordAuditEvent({
          db,
          actor,
          action: "assessment.requested",
          resourceId: assessmentId,
          details: {
            applicationId: id,
            policyVersionId,
            previousAssessmentId,
            agent: retry?.agent ?? null,
          },
        });
        return { tenantId: organizationId, assessmentId };
      },
    });
    return result;
  };
  const find = async ({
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
        const row = await requireEntityManager(db)
          .getRepository(UnderwritingAssessmentEntity)
          .findOneBy({ organizationId, id: assessmentId, applicationId: id });
        if (!row)
          throwError(404, "ASSESSMENT_NOT_FOUND", "Assessment not found");
        return row;
      },
    });
    return result;
  };
  const list = async ({
    identity,
    organizationId,
    id,
  }: ApplicationSelectionInput) => {
    const result = await tenants.authorized({
      identity,
      organizationId,
      allowed: ["owner", "admin", "analyst", "reviewer"],
      run: async (db) => {
        const rows = await requireEntityManager(db)
          .getRepository(UnderwritingAssessmentEntity)
          .find({
            where: { organizationId, applicationId: id },
            order: { createdAt: "DESC", id: "DESC" },
            take: 20,
          });
        return rows;
      },
    });
    return result;
  };
  const mutate = async <T>({ payload, run }: AssessmentMutation<T>) => {
    const result = await tenants.session({
      identity: { subject: "background-worker" },
      organizationId: payload.tenantId,
      run: async (db) => {
        const manager = requireEntityManager(db);
        const record = await manager
          .getRepository(UnderwritingAssessmentEntity)
          .findOne({
            where: {
              organizationId: payload.tenantId,
              id: payload.assessmentId,
            },
            lock: { mode: "pessimistic_write" },
          });
        if (!record)
          throwError(422, "ASSESSMENT_NOT_FOUND", "Assessment not found");
        const value = await run(record, manager);
        return value;
      },
    });
    return result;
  };
  const load = async (payload: AssessmentJob) => {
    const record = await mutate({ payload, run: async (record) => record });
    await tenants.authorized({
      identity: { subject: record.requestedBy },
      organizationId: record.organizationId,
      allowed: ["owner", "admin", "analyst", "reviewer"],
      run: async () => undefined,
    });
    return record;
  };
  const claim = async ({ payload, agent }: AssessmentAgentClaimInput) => {
    const result = await mutate({
      payload,
      run: async (record, manager) => {
        if (
          [Status.COMPLETED, Status.PARTIAL_FAILURE].includes(record.status) ||
          !["pending", "running"].includes(record.agents[agent].status)
        )
          return null;
        const token = uuid();
        record.agents[agent] = {
          ...record.agents[agent],
          status: "running",
          token,
        };
        await manager.getRepository(UnderwritingAssessmentEntity).update(
          { organizationId: record.organizationId, id: record.id },
          {
            agents: record.agents,
            status: Status.RUNNING,
            updatedAt: new Date(),
          },
        );
        return token;
      },
    });
    return result;
  };
  const checkpoint = async ({
    payload,
    agent,
    token,
    result,
    errorCode,
  }: AssessmentAgentMutation) => {
    await mutate({
      payload,
      run: async (record, manager) => {
        if (
          record.agents[agent].token !== token ||
          record.agents[agent].status !== "running"
        )
          return;
        const application = await manager
          .getRepository(ApplicationEntity)
          .findOneBy({
            organizationId: record.organizationId,
            id: record.applicationId,
          });
        const stale =
          !application || application.revision !== record.applicationRevision;
        record.agents[agent] = {
          status: result && !stale ? "completed" : "failed",
          token,
          result: stale ? null : (result ?? null),
          errorCode: stale ? "APPLICATION_CHANGED" : (errorCode ?? null),
        };
        await manager
          .getRepository(UnderwritingAssessmentEntity)
          .update(
            { organizationId: record.organizationId, id: record.id },
            { agents: record.agents, updatedAt: new Date() },
          );
      },
    });
  };
  const finish = async (payload: AssessmentJob) => {
    await mutate({
      payload,
      run: async (record, manager) => {
        if ([Status.COMPLETED, Status.PARTIAL_FAILURE].includes(record.status))
          return;
        if (
          Object.values(record.agents).some((agent) =>
            ["pending", "running"].includes(agent.status),
          )
        )
          return;
        const status = Object.values(record.agents).every(
          (agent) => agent.status === "completed",
        )
          ? Status.COMPLETED
          : Status.PARTIAL_FAILURE;
        await manager
          .getRepository(UnderwritingAssessmentEntity)
          .update(
            { organizationId: record.organizationId, id: record.id },
            { status, updatedAt: new Date() },
          );
      },
    });
  };
  const terminal = async (payload: AssessmentJob) => {
    await mutate({
      payload,
      run: async (record, manager) => {
        if ([Status.COMPLETED, Status.PARTIAL_FAILURE].includes(record.status))
          return;
        for (const role of Object.values(AssessmentAgentRole)) {
          if (["pending", "running"].includes(record.agents[role].status))
            record.agents[role] = {
              ...record.agents[role],
              status: "failed",
              errorCode: "ASSESSMENT_WORKFLOW_INTERRUPTED",
            };
        }
        await manager.getRepository(UnderwritingAssessmentEntity).update(
          { organizationId: record.organizationId, id: record.id },
          {
            status: Status.PARTIAL_FAILURE,
            agents: record.agents,
            updatedAt: new Date(),
          },
        );
      },
    });
  };
  return { start, find, list, load, claim, checkpoint, finish, terminal };
};
export default createUnderwritingAssessmentRepository;
