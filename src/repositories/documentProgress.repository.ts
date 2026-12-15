import { In, Not } from "typeorm";

import { DocumentRemovalEntity } from "@src/entities/documentRemoval.entity";
import { DocumentEntity } from "@src/entities/document.entity";
import { DocumentProgressStageEntity } from "@src/entities/documentProgressStage.entity";
import { PolicyMetadataEntity } from "@src/entities/policyMetadata.entity";
import { ProcessingEntity } from "@src/entities/processing.entity";
import { DOCUMENT_ERRORS } from "@constants/upload-document.constants";
import {
  DOCUMENT_PROGRESS_EVENT_ERRORS,
  DOCUMENT_PROGRESS_TERMINAL_STAGE_STATUSES,
  DocumentStageStatus,
} from "@constants/document-progress.constants";
import { DocumentType } from "@models/document.model";
import type { OrganizationRole } from "@models/underwriting.model";
import createTenantService from "@services/tenant.service";
import type {
  DocumentProgressRepository,
  DocumentProgressRepositoryDependencies,
  DocumentProgressStatusInput,
  DocumentProgressUpdateInput,
} from "@src/types/document-progress.types";
import { buildDocumentProgressSnapshot } from "@utils/document-progress";
import { requireEntityManager } from "@utils/entity-manager";
import { throwError } from "@utils/throw-error";

const readRoles: OrganizationRole[] = [
  "owner",
  "admin",
  "analyst",
  "reviewer",
  "viewer",
];

const createDocumentProgressRepository = ({
  database,
}: DocumentProgressRepositoryDependencies): DocumentProgressRepository => {
  const tenants = createTenantService(database);
  const inspect = async ({
    manager,
    organizationId,
    documentId,
  }: {
    manager: ReturnType<typeof requireEntityManager>;
    organizationId: string;
    documentId: string;
  }) => {
    const [document, removed] = await Promise.all([
      manager.getRepository(DocumentEntity).findOneBy({
        organizationId,
        id: documentId,
      }),
      manager
        .getRepository(DocumentRemovalEntity)
        .existsBy({ organizationId, documentId }),
    ]);
    if (!document) {
      const { code, message } = DOCUMENT_ERRORS.DOCUMENT_NOT_FOUND;
      throwError(404, code, message);
    }
    if (document.type !== DocumentType.POLICY) {
      const { code, message } = DOCUMENT_PROGRESS_EVENT_ERRORS.NOT_POLICY;
      throwError(409, code, message);
    }
    if (removed) {
      const { code, message } = DOCUMENT_ERRORS.POLICY_REMOVED;
      throwError(410, code, message);
    }
    return document;
  };
  const load = async ({
    manager,
    organizationId,
    documentId,
  }: {
    manager: ReturnType<typeof requireEntityManager>;
    organizationId: string;
    documentId: string;
  }) => {
    const [processing, metadata, stages] = await Promise.all([
      manager
        .getRepository(ProcessingEntity)
        .findOneBy({ organizationId, documentId }),
      manager.getRepository(PolicyMetadataEntity).findOne({
        where: { organizationId, documentId },
        order: { updatedAt: "DESC" },
      }),
      manager.getRepository(DocumentProgressStageEntity).find({
        where: { organizationId, documentId },
      }),
    ]);
    return { processing, metadata, stages };
  };

  const record = async (input: DocumentProgressUpdateInput) => {
    const { payload, update } = input;
    const result = await tenants.session({
      identity: { subject: "background-worker" },
      organizationId: payload.tenantId,
      run: async (db) => {
        const manager = requireEntityManager(db);
        const document = await inspect({
          manager,
          organizationId: payload.tenantId,
          documentId: payload.documentId,
        });
        const stages = manager.getRepository(DocumentProgressStageEntity);
        const existing = await stages.findOneBy({
          organizationId: payload.tenantId,
          documentId: payload.documentId,
          stage: update.stage,
        });
        const now = new Date();
        const terminalStatus = DOCUMENT_PROGRESS_TERMINAL_STAGE_STATUSES.some(
          (status) => status === update.status,
        );
        if (!existing) {
          await stages.insert({
            organizationId: payload.tenantId,
            documentId: payload.documentId,
            stage: update.stage,
            status: update.status,
            errorCode: update.errorCode ?? null,
            startedAt:
              update.status === DocumentStageStatus.PROCESSING ? now : null,
            completedAt: terminalStatus ? now : null,
            updatedAt: now,
          });
        } else {
          if (
            [
              DocumentStageStatus.COMPLETED,
              DocumentStageStatus.SKIPPED,
            ].includes(existing.status)
          )
            return null;
          const result = await stages.update(
            {
              organizationId: payload.tenantId,
              documentId: payload.documentId,
              stage: update.stage,
              status: Not(
                In([
                  DocumentStageStatus.COMPLETED,
                  DocumentStageStatus.SKIPPED,
                ]),
              ),
            },
            {
              status: update.status,
              errorCode: update.errorCode ?? null,
              startedAt:
                existing.startedAt ??
                (update.status === DocumentStageStatus.PROCESSING ? now : null),
              completedAt: terminalStatus ? now : null,
              updatedAt: now,
            },
          );
          if (!result.affected) return null;
        }
        const loaded = await load({
          manager,
          organizationId: payload.tenantId,
          documentId: payload.documentId,
        });
        return buildDocumentProgressSnapshot({
          document,
          ...loaded,
          changed: update,
        });
      },
    });
    return result;
  };

  const snapshot = async ({
    identity,
    organizationId,
    documentId,
  }: DocumentProgressStatusInput) => {
    const result = await tenants.authorized({
      identity,
      organizationId,
      allowed: readRoles,
      run: async (db) => {
        const manager = requireEntityManager(db);
        const document = await inspect({
          manager,
          organizationId,
          documentId,
        });
        const loaded = await load({
          manager,
          organizationId,
          documentId,
        });
        return buildDocumentProgressSnapshot({ document, ...loaded });
      },
    });
    return result;
  };
  return { record, snapshot };
};
export default createDocumentProgressRepository;
