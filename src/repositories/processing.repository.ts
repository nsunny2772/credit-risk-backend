import { In, Not } from "typeorm";
import { v5 as policyId } from "uuid";

import {
  JOB_ERRORS,
  ProcessingStatus,
  JobErrorCategory,
} from "@constants/job.constants";
import { DocumentStatus, DocumentType } from "@models/document.model";
import { DocumentRemovalEntity } from "@src/entities/documentRemoval.entity";
import { DocumentEntity } from "@src/entities/document.entity";
import { PolicyExtractionEntity } from "@src/entities/policyExtraction.entity";
import { PolicyVersionEntity } from "@src/entities/policyVersion.entity";
import { ProcessingEntity } from "@src/entities/processing.entity";
import { policyDocumentJobId } from "@src/jobs/policyDocument.job";
import type {
  ProcessingRepository,
  ProcessingRepositoryDependencies,
  ProcessingEnqueueInput,
  ProcessingAttemptInput,
  ProcessingFinishInput,
  ProcessPolicyDocumentJob,
  RegisterProcessingInput,
} from "@src/types/job.types";
import createTenantService from "@services/tenant.service";
import { mapDocumentEntity } from "@utils/document-entity";
import { requireEntityManager } from "@utils/entity-manager";
import { throwError } from "@utils/throw-error";

const { INVALID_DOCUMENT } = JOB_ERRORS;
export const registerDocumentProcessing = async ({
  db,
  document,
}: RegisterProcessingInput) => {
  if (document.type !== DocumentType.POLICY) return;
  const payload = {
    tenantId: document.organizationId,
    policyId: policyId(document.policyKey!, document.organizationId),
    policyVersionId: document.id,
    documentId: document.id,
  };
  const jobId = policyDocumentJobId(payload);
  await requireEntityManager(db)
    .getRepository(ProcessingEntity)
    .createQueryBuilder()
    .insert()
    .values({
      organizationId: payload.tenantId,
      documentId: payload.documentId,
      policyId: payload.policyId,
      policyVersionId: payload.policyVersionId,
      jobId,
    })
    .orIgnore()
    .execute();
};
const createProcessingRepository = ({
  database,
}: ProcessingRepositoryDependencies): ProcessingRepository => {
  const tenants = createTenantService(database);
  const getPayload = async ({
    identity,
    organizationId,
    documentId,
  }: ProcessingEnqueueInput) => {
    const payload = await tenants.authorized({
      identity: identity,
      organizationId: organizationId,
      allowed: ["owner", "admin"],
      run: async (db) => {
        const record = await requireEntityManager(db)
          .getRepository(ProcessingEntity)
          .findOneBy({ organizationId, documentId });
        if (!record) {
          const { code, message } = INVALID_DOCUMENT;
          throwError(409, code, message);
        }
        const { policyId, policyVersionId } = record;
        return {
          tenantId: organizationId,
          documentId,
          policyId,
          policyVersionId,
        };
      },
    });
    return payload;
  };
  const markQueued = async ({
    identity,
    organizationId,
    documentId,
  }: ProcessingEnqueueInput) => {
    await tenants.authorized({
      identity: identity,
      organizationId: organizationId,
      allowed: ["owner", "admin"],
      run: async (db) => {
        await requireEntityManager(db)
          .getRepository(ProcessingEntity)
          .update(
            { organizationId, documentId, status: ProcessingStatus.UPLOADED },
            { status: ProcessingStatus.QUEUED, updatedAt: new Date() },
          );
      },
    });
  };
  const begin = async ({ payload, token, attempt }: ProcessingAttemptInput) => {
    const document = await tenants.session({
      identity: { subject: "background-worker" },
      organizationId: payload.tenantId,
      run: async (db) => {
        const manager = requireEntityManager(db);
        if (
          await manager.getRepository(DocumentRemovalEntity).existsBy({
            organizationId: payload.tenantId,
            documentId: payload.documentId,
          })
        )
          return null;
        const processing = manager.getRepository(ProcessingEntity);
        const record = await processing.findOne({
          where: {
            organizationId: payload.tenantId,
            documentId: payload.documentId,
            policyVersionId: payload.policyVersionId,
            policyId: payload.policyId,
            jobId: policyDocumentJobId(payload),
          },
          lock: { mode: "pessimistic_write" },
        });
        if (!record) {
          const { code, message } = INVALID_DOCUMENT;
          throwError(409, code, message);
        }
        const original = await manager.getRepository(DocumentEntity).findOneBy({
          organizationId: payload.tenantId,
          id: payload.documentId,
        });
        const version = await manager
          .getRepository(PolicyVersionEntity)
          .findOneBy({
            organizationId: payload.tenantId,
            id: payload.policyVersionId,
          });
        if (
          !original ||
          !version ||
          original.type !== DocumentType.POLICY ||
          original.status !== DocumentStatus.STORED ||
          policyId(original.policyKey!, original.organizationId) !==
            payload.policyId ||
          version.originalObjectKey !== original.objectKey ||
          version.originalSha256 !== original.sha256 ||
          (!original.uploadFirst &&
            (version.policyKey !== original.policyKey ||
              version.version !== original.policyVersion))
        ) {
          const { code, message } = INVALID_DOCUMENT;
          throwError(409, code, message);
        }
        const savedExtraction = await manager
          .getRepository(PolicyExtractionEntity)
          .findOne({
            where: {
              organizationId: payload.tenantId,
              documentId: payload.documentId,
            },
            order: { requestedAt: "DESC" },
          });
        if (savedExtraction?.normalizedKey && savedExtraction.quality)
          return null;
        if (
          [
            ProcessingStatus.PARSED,
            ProcessingStatus.CHUNKING,
            ProcessingStatus.CHUNKED,
            ProcessingStatus.REVIEW_REQUIRED,
          ].includes(record.status)
        )
          return null;
        await processing.update(
          { organizationId: payload.tenantId, documentId: payload.documentId },
          {
            status: ProcessingStatus.PROCESSING,
            attempt,
            attemptToken: token,
            errorCategory: null,
            updatedAt: new Date(),
          },
        );
        const result = mapDocumentEntity({
          document: original,
          processingStatus: ProcessingStatus.PROCESSING,
        });
        return result;
      },
    });
    return document;
  };
  const finish = async ({
    payload,
    token,
    status,
    errorCategory,
  }: ProcessingFinishInput) => {
    await tenants.session({
      identity: { subject: "background-worker" },
      organizationId: payload.tenantId,
      run: async (db) => {
        await requireEntityManager(db)
          .getRepository(ProcessingEntity)
          .update(
            {
              organizationId: payload.tenantId,
              documentId: payload.documentId,
              attemptToken: token,
              status: Not(
                In([
                  ProcessingStatus.PARSED,
                  ProcessingStatus.CHUNKING,
                  ProcessingStatus.CHUNKED,
                  ProcessingStatus.REVIEW_REQUIRED,
                ]),
              ),
            },
            {
              status,
              errorCategory: errorCategory ?? null,
              updatedAt: new Date(),
            },
          );
      },
    });
  };
  const failTerminal = async (payload: ProcessPolicyDocumentJob) => {
    await tenants.session({
      identity: { subject: "background-worker" },
      organizationId: payload.tenantId,
      run: async (db) => {
        await requireEntityManager(db)
          .getRepository(ProcessingEntity)
          .update(
            {
              organizationId: payload.tenantId,
              documentId: payload.documentId,
              policyVersionId: payload.policyVersionId,
              policyId: payload.policyId,
              jobId: policyDocumentJobId(payload),
              status: Not(
                In([
                  ProcessingStatus.PROCESSED,
                  ProcessingStatus.PARSED,
                  ProcessingStatus.CHUNKING,
                  ProcessingStatus.CHUNKED,
                  ProcessingStatus.REVIEW_REQUIRED,
                  ProcessingStatus.FAILED,
                ]),
              ),
            },
            {
              status: ProcessingStatus.FAILED,
              errorCategory: JobErrorCategory.INFRASTRUCTURE_UNAVAILABLE,
              updatedAt: new Date(),
            },
          );
      },
    });
  };
  return { getPayload, markQueued, begin, finish, failTerminal };
};
export default createProcessingRepository;
