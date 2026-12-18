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
import createSessionService from "@services/session.service";
import type {
  DocumentProgressRepository,
  DocumentProgressRepositoryDependencies,
  DocumentProgressStatusInput,
  DocumentProgressUpdateInput,
} from "@src/types/document-progress.types";
import { buildDocumentProgressSnapshot } from "@utils/document-progress";
import { requireEntityManager } from "@utils/entity-manager";
import { throwError } from "@utils/throw-error";

const createDocumentProgressRepository = ({
  database,
}: DocumentProgressRepositoryDependencies): DocumentProgressRepository => {
  const sessions = createSessionService(database);
  const inspect = async ({
    manager,
    documentId,
  }: {
    manager: ReturnType<typeof requireEntityManager>;
    documentId: string;
  }) => {
    const [document, removed] = await Promise.all([
      manager.getRepository(DocumentEntity).findOneBy({ id: documentId }),
      manager
        .getRepository(DocumentRemovalEntity)
        .existsBy({ documentId }),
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
    documentId,
  }: {
    manager: ReturnType<typeof requireEntityManager>;
    documentId: string;
  }) => {
    const [processing, metadata, stages] = await Promise.all([
      manager
        .getRepository(ProcessingEntity)
        .findOneBy({ documentId }),
      manager.getRepository(PolicyMetadataEntity).findOne({
        where: { documentId },
        order: { updatedAt: "DESC" },
      }),
      manager.getRepository(DocumentProgressStageEntity).find({
        where: { documentId },
      }),
    ]);
    return { processing, metadata, stages };
  };

  const record = async (input: DocumentProgressUpdateInput) => {
    const { payload, update } = input;
    const result = await sessions.run({
      run: async (db) => {
        const manager = requireEntityManager(db);
        const document = await inspect({
          manager,
          documentId: payload.documentId,
        });
        const stages = manager.getRepository(DocumentProgressStageEntity);
        const existing = await stages.findOneBy({
          documentId: payload.documentId,
          stage: update.stage,
        });
        const now = new Date();
        const terminalStatus = DOCUMENT_PROGRESS_TERMINAL_STAGE_STATUSES.some(
          (status) => status === update.status,
        );
        if (!existing) {
          await stages.insert({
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

  const snapshot = async ({ documentId }: DocumentProgressStatusInput) => {
    const result = await sessions.run({
      run: async (db) => {
        const manager = requireEntityManager(db);
        const document = await inspect({ manager, documentId });
        const loaded = await load({ manager, documentId });
        return buildDocumentProgressSnapshot({ document, ...loaded });
      },
    });
    return result;
  };
  return { record, snapshot };
};
export default createDocumentProgressRepository;
