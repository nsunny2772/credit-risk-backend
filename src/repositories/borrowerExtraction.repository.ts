import { v5 as uuid, v4 as randomUUID } from "uuid";

import {
  BORROWER_PIPELINE,
  BORROWER_EXTRACTION_ERRORS,
  BorrowerExtractionStatus,
} from "@constants/borrower-extraction.constants";
import {
  DocumentType,
  DocumentStatus,
  DocumentMimeType,
} from "@models/document.model";
import { BorrowerExtractionEntity } from "@src/entities/borrowerExtraction.entity";
import { DocumentEntity } from "@src/entities/document.entity";
import createTenantService from "@services/tenant.service";
import { recordAuditEvent } from "@repositories/audit.repository";
import type {
  BorrowerExtractionRepository,
  BorrowerExtractionRepositoryDependencies,
} from "@src/types/borrower-extraction.types";
import { requireEntityManager } from "@utils/entity-manager";
import { throwError } from "@utils/throw-error";

const createBorrowerExtractionRepository = ({
  database,
}: BorrowerExtractionRepositoryDependencies): BorrowerExtractionRepository => {
  const tenants = createTenantService(database);
  const request: BorrowerExtractionRepository["request"] = async ({
    identity,
    organizationId,
    id,
  }) => {
    const result = await tenants.authorized({
      identity,
      organizationId,
      allowed: ["owner", "admin", "analyst"],
      run: async (db, actor) => {
        const manager = requireEntityManager(db);
        const document = await manager.getRepository(DocumentEntity).findOne({
          where: {
            organizationId,
            id,
            type: DocumentType.BORROWER,
            status: DocumentStatus.STORED,
            mediaType: DocumentMimeType.PDF,
            documentType: "bank_statement",
          },
          lock: { mode: "pessimistic_write" },
        });
        if (!document) {
          const { code, message } = BORROWER_EXTRACTION_ERRORS.INELIGIBLE;
          throwError(422, code, message);
        }
        const runId = uuid(
          `${document.id}:${BORROWER_PIPELINE}`,
          organizationId,
        );
        const repository = manager.getRepository(BorrowerExtractionEntity);
        const existing = await repository.findOneBy({
          organizationId,
          id: runId,
        });
        if (!existing) {
          await repository.insert({
            organizationId,
            id: runId,
            documentId: id,
            pipelineVersion: BORROWER_PIPELINE,
            sourceSha256: document.sha256,
          });
          await recordAuditEvent({
            db,
            actor,
            action: "borrower_extraction.requested",
            resourceId: runId,
            details: { documentId: id, applicationId: document.applicationId },
          });
        }
        return { tenantId: organizationId, runId };
      },
    });
    return result;
  };
  const inspect: BorrowerExtractionRepository["inspect"] = async ({
    identity,
    organizationId,
    id,
  }) => {
    const result = await tenants.authorized({
      identity,
      organizationId,
      allowed: ["owner", "admin", "analyst", "reviewer"],
      run: async (db) => {
        const rows = await requireEntityManager(db)
          .getRepository(BorrowerExtractionEntity)
          .find({
            where: { organizationId, documentId: id },
            order: { createdAt: "DESC" },
            take: 10,
          });
        return rows;
      },
    });
    return result;
  };
  const load: BorrowerExtractionRepository["load"] = async (payload) => {
    const result = await tenants.session({
      identity: { subject: "background-worker" },
      organizationId: payload.tenantId,
      run: async (db) => {
        const manager = requireEntityManager(db);
        const record = await manager
          .getRepository(BorrowerExtractionEntity)
          .findOneBy({ organizationId: payload.tenantId, id: payload.runId });
        if (!record) {
          const { code, message } = BORROWER_EXTRACTION_ERRORS.NOT_FOUND;
          throwError(422, code, message);
        }
        const document = await manager.getRepository(DocumentEntity).findOneBy({
          organizationId: payload.tenantId,
          id: record.documentId,
          type: DocumentType.BORROWER,
          status: DocumentStatus.STORED,
          mediaType: DocumentMimeType.PDF,
          documentType: "bank_statement",
        });
        if (!document || document.sha256 !== record.sourceSha256) {
          const { code, message } = BORROWER_EXTRACTION_ERRORS.INTEGRITY;
          throwError(422, code, message);
        }
        if (record.status !== BorrowerExtractionStatus.REVIEW_REQUIRED) {
          record.attemptToken = randomUUID();
          await manager.getRepository(BorrowerExtractionEntity).update(
            { organizationId: record.organizationId, id: record.id },
            {
              attemptToken: record.attemptToken,
              status: BorrowerExtractionStatus.PROCESSING,
              updatedAt: new Date(),
            },
          );
        }
        return { record, document };
      },
    });
    return result;
  };
  const update: BorrowerExtractionRepository["update"] = async ({
    payload,
    token,
    changes,
  }) => {
    await tenants.session({
      identity: { subject: "background-worker" },
      organizationId: payload.tenantId,
      run: async (db) => {
        const repository = requireEntityManager(db).getRepository(
          BorrowerExtractionEntity,
        );
        const record = await repository.findOne({
          where: { organizationId: payload.tenantId, id: payload.runId },
          lock: { mode: "pessimistic_write" },
        });
        if (
          !record ||
          record.status === BorrowerExtractionStatus.REVIEW_REQUIRED
        )
          return;
        if (record.attemptToken !== token)
          throwError(
            409,
            "STALE_BORROWER_ATTEMPT",
            "A newer borrower extraction attempt owns this work",
          );
        await repository.save({
          ...record,
          ...changes,
          organizationId: record.organizationId,
          id: record.id,
          updatedAt: new Date(),
        });
      },
    });
  };
  return { request, inspect, load, update };
};
export default createBorrowerExtractionRepository;
