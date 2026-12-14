import { v5 as uuid } from "uuid";

import { EXTRACTION_ERRORS } from "@constants/extraction.constants";
import { ProcessingStatus } from "@constants/job.constants";
import { PolicyExtractionEntity } from "@src/entities/policyExtraction.entity";
import { ProcessingEntity } from "@src/entities/processing.entity";
import { policyDocumentJobId } from "@src/jobs/policyDocument.job";
import createTenantService from "@services/tenant.service";
import type { DocumentSelection } from "@models/document.model";
import type {
  ExtractionRepository,
  ExtractionRepositoryDependencies,
  ExtractionAttempt,
  EnsureAnalysisInput,
  PersistJobInput,
  CaptureResponseInput,
  CompleteExtractionInput,
  StageInput,
  ExtractionMutation,
  LoadExtractionInput,
} from "@src/types/extraction.types";
import { recordAuditEvent } from "@repositories/audit.repository";
import { requireEntityManager } from "@utils/entity-manager";
import { throwError } from "@utils/throw-error";

const { ATTEMPT_EXPIRED, EXTRACTION_INTEGRITY } = EXTRACTION_ERRORS;
const createExtractionRepository = ({
  database,
}: ExtractionRepositoryDependencies): ExtractionRepository => {
  const tenants = createTenantService(database);
  const mutate = async <T>({ attempt, run }: ExtractionMutation<T>) => {
    const result = await tenants.session({
      identity: { subject: "background-worker" },
      organizationId: attempt.payload.tenantId,
      run: async (db) => {
        const manager = requireEntityManager(db);
        const { payload, token } = attempt;
        const processing = await manager
          .getRepository(ProcessingEntity)
          .findOne({
            where: {
              organizationId: payload.tenantId,
              documentId: payload.documentId,
              policyId: payload.policyId,
              policyVersionId: payload.policyVersionId,
              jobId: policyDocumentJobId(payload),
            },
            lock: { mode: "pessimistic_write" },
          });
        if (
          !processing ||
          processing.attemptToken !== token ||
          [ProcessingStatus.PARSED, ProcessingStatus.REVIEW_REQUIRED].includes(
            processing.status,
          )
        ) {
          const { code, message } = ATTEMPT_EXPIRED;
          throwError(409, code, message);
        }
        const value = await run(manager, db);
        return value;
      },
    });
    return result;
  };
  const load = async ({ manager, attempt }: LoadExtractionInput) => {
    const record = await manager.getRepository(PolicyExtractionEntity).findOne({
      where: {
        organizationId: attempt.payload.tenantId,
        documentId: attempt.payload.documentId,
        pipelineVersion: attempt.pipelineVersion,
      },
      lock: { mode: "pessimistic_write" },
    });
    if (!record) {
      const { code, message } = EXTRACTION_INTEGRITY;
      throwError(503, code, message);
    }
    return record;
  };
  const ensure = async (input: EnsureAnalysisInput) => {
    const result = await mutate({
      attempt: input,
      run: async (manager) => {
        const { payload, document, pipelineVersion, clientRequestToken } =
          input;
        const repository = manager.getRepository(PolicyExtractionEntity);
        await repository
          .createQueryBuilder()
          .insert()
          .values({
            organizationId: payload.tenantId,
            id: uuid(`${document.id}:${pipelineVersion}`, payload.tenantId),
            documentId: document.id,
            policyVersionId: payload.policyVersionId,
            pipelineVersion,
            sourceSha256: document.sha256,
            storageNamespace: document.storageNamespace,
            clientRequestToken,
          })
          .orIgnore()
          .execute();
        const record = await load({ manager, attempt: input });
        if (
          record.sourceSha256 !== document.sha256 ||
          record.storageNamespace !== document.storageNamespace ||
          record.policyVersionId !== payload.policyVersionId ||
          record.clientRequestToken !== clientRequestToken
        ) {
          const { code, message } = EXTRACTION_INTEGRITY;
          throwError(503, code, message);
        }
        return record;
      },
    });
    return result;
  };
  const recordStarted = async (input: PersistJobInput) => {
    await mutate({
      attempt: input,
      run: async (manager, db) => {
        const record = await load({ manager, attempt: input });
        if (
          record.textractJobId &&
          record.textractJobId !== input.textractJobId
        ) {
          const { code, message } = EXTRACTION_INTEGRITY;
          throwError(503, code, message);
        }
        if (!record.textractJobId)
          await recordAuditEvent({
            db,
            actor: {
              subject: "background-worker",
              organizationId: record.organizationId,
              role: "admin",
            },
            action: "policy_textract.started",
            resourceId: record.documentId,
            details: { pipelineVersion: record.pipelineVersion },
          });
        await manager.getRepository(PolicyExtractionEntity).update(
          { organizationId: record.organizationId, id: record.id },
          {
            textractJobId: input.textractJobId,
            startedAt: record.startedAt ?? new Date(),
            textractStatus: "IN_PROGRESS",
          },
        );
      },
    });
  };
  const reserveGet = async (input: ExtractionAttempt) => {
    const result = await mutate({
      attempt: input,
      run: async (manager) => {
        const record = await load({ manager, attempt: input });
        const getCalls = record.getCalls + 1;
        await manager
          .getRepository(PolicyExtractionEntity)
          .update(
            { organizationId: record.organizationId, id: record.id },
            { getCalls },
          );
        return getCalls;
      },
    });
    return result;
  };
  const capture = async (input: CaptureResponseInput) => {
    await mutate({
      attempt: input,
      run: async (manager) => {
        const record = await load({ manager, attempt: input });
        if (record.nextToken !== input.expectedNextToken) {
          const { code, message } = ATTEMPT_EXPIRED;
          throwError(409, code, message);
        }
        const rawParts = input.part
          ? [...record.rawParts, input.part]
          : record.rawParts;
        const rawBytes = rawParts.reduce(
          (total, part) => total + part.bytes,
          0,
        );
        await manager.getRepository(PolicyExtractionEntity).update(
          { organizationId: record.organizationId, id: record.id },
          {
            rawParts,
            rawBytes,
            nextToken: input.nextToken,
            textractStatus: input.textractStatus,
            pageCount: input.pageCount ?? record.pageCount,
            completedAt: input.part && !input.nextToken ? new Date() : null,
          },
        );
      },
    });
  };
  const stage = async (input: StageInput) => {
    await mutate({
      attempt: input,
      run: async (manager) => {
        await manager.getRepository(ProcessingEntity).update(
          {
            organizationId: input.payload.tenantId,
            documentId: input.payload.documentId,
            attemptToken: input.token,
          },
          { status: input.status, updatedAt: new Date() },
        );
      },
    });
  };
  const complete = async (input: CompleteExtractionInput) => {
    await mutate({
      attempt: input,
      run: async (manager, db) => {
        const record = await load({ manager, attempt: input });
        await recordAuditEvent({
          db,
          actor: {
            subject: "background-worker",
            organizationId: record.organizationId,
            role: "admin",
          },
          action: "policy_textract.completed",
          resourceId: record.documentId,
          details: {
            pipelineVersion: record.pipelineVersion,
            status: input.quality.status,
            metrics: input.quality.metrics,
          },
        });
        if (input.quality.status === ProcessingStatus.REVIEW_REQUIRED)
          await recordAuditEvent({
            db,
            actor: {
              subject: "background-worker",
              organizationId: record.organizationId,
              role: "admin",
            },
            action: "policy_extraction.flagged",
            resourceId: record.documentId,
            details: {
              warningCodes: input.quality.warnings.map(
                (warning) => warning.code,
              ),
            },
          });
        await manager.getRepository(PolicyExtractionEntity).update(
          { organizationId: record.organizationId, id: record.id },
          {
            normalizedKey: input.normalized.key,
            normalizedSha256: input.normalized.sha256,
            normalizedBytes: input.normalized.bytes,
            quality: input.quality,
            parserVersion: input.parserVersion,
          },
        );
        await manager.getRepository(ProcessingEntity).update(
          {
            organizationId: input.payload.tenantId,
            documentId: input.payload.documentId,
            attemptToken: input.token,
          },
          {
            status: input.quality.status,
            errorCategory: null,
            updatedAt: new Date(),
          },
        );
      },
    });
  };
  const findForAnalyst = async ({
    identity,
    organizationId,
    id,
  }: DocumentSelection) => {
    const result = await tenants.authorized({
      identity,
      organizationId,
      allowed: ["owner", "admin", "analyst", "reviewer"],
      run: async (db) => {
        const record = await requireEntityManager(db)
          .getRepository(PolicyExtractionEntity)
          .findOne({
            where: { organizationId, documentId: id },
            order: { requestedAt: "DESC" },
          });
        return record;
      },
    });
    return result;
  };
  return {
    ensure,
    recordStarted,
    reserveGet,
    capture,
    stage,
    complete,
    findForAnalyst,
  };
};
export default createExtractionRepository;
