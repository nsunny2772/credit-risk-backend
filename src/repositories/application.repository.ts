import { createHash } from "node:crypto";

import { MoreThan } from "typeorm";
import { v4 as uuid } from "uuid";

import {
  APPLICATION_TRANSITIONS,
  APPLICATION_LIFECYCLE_ERRORS,
  ApplicationStatus,
} from "@constants/application.constants";
import { DocumentStatus, DocumentType } from "@models/document.model";
import { DocumentEntity } from "@src/entities/document.entity";
import { APPLICATION_ERRORS } from "@constants/application.constants";
import { recordAuditEvent } from "@repositories/audit.repository";
import type { AppDatabase } from "@repositories/borrower.repository";
import { ApplicationEntity } from "@src/entities/application.entity";
import type {
  TransitionApplicationInput,
  ApplicationListInput,
  ApplicationSelectionInput,
  CreateApplicationInput,
} from "@src/types/repository.types";
import createSessionService from "@services/session.service";
import { requireEntityManager } from "@utils/entity-manager";
import { throwError } from "@utils/throw-error";

const { APPLICATION_NOT_FOUND, REQUEST_KEY_CONFLICT } = APPLICATION_ERRORS;
const mapApplication = (entity: ApplicationEntity) => {
  const { requestKey, requestHash, createdAt, updatedAt, ...application } =
    entity;
  void requestKey;
  void requestHash;
  return {
    ...application,
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
  };
};
const createApplicationRepository = (database: AppDatabase) => {
  const sessions = createSessionService(database);
  const list = async ({ after }: ApplicationListInput) => {
    const result = await sessions.run({
      run: async (db) => {
        const rows = await requireEntityManager(db)
          .getRepository(ApplicationEntity)
          .find({
            where: {
              ...(after ? { id: MoreThan(after) } : {}),
            },
            order: { id: "ASC" },
            take: 51,
          });
        const applications = rows.slice(0, 50).map(mapApplication);
        return {
          applications,
          nextCursor:
            rows.length > 50 ? (applications.at(-1)?.id ?? null) : null,
        };
      },
    });
    return result;
  };
  const find = async ({ id }: ApplicationSelectionInput) => {
    const result = await sessions.run({
      run: async (db) => {
        const entity = await requireEntityManager(db)
          .getRepository(ApplicationEntity)
          .findOneBy({ id });
        if (!entity) {
          const { code, message } = APPLICATION_NOT_FOUND;
          throwError(404, code, message);
        }
        const application = mapApplication(entity);
        return application;
      },
    });
    return result;
  };
  const create = async ({
    identity,
    input,
    requestKey,
  }: CreateApplicationInput) => {
    const result = await sessions.run({
      run: async (db, actor) => {
        const hash = createHash("sha256")
          .update(JSON.stringify(input))
          .digest("hex");
        await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
          `${identity.subject}:${requestKey}`,
        ]);
        const applications =
          requireEntityManager(db).getRepository(ApplicationEntity);
        const previous = await applications.findOneBy({
          createdBy: identity.subject,
          requestKey,
        });
        if (previous) {
          if (previous.requestHash !== hash) {
            const { code, message } = REQUEST_KEY_CONFLICT;
            throwError(409, code, message);
          }
          const application = mapApplication(previous);
          return application;
        }
        const id = uuid();
        await applications.insert({
          ...input,
          id,
          createdBy: identity.subject,
          requestKey,
          requestHash: hash,
        });
        await recordAuditEvent({
          db,
          actor,
          action: "application_created",
          resourceId: id,
          details: { productCode: input.productCode },
        });
        const entity = await applications.findOneByOrFail({ id });
        const application = mapApplication(entity);
        return application;
      },
    });
    return result;
  };
  const transition = async ({
    id,
    status,
    expectedRevision,
    reason,
  }: TransitionApplicationInput) => {
    const result = await sessions.run({
      run: async (db, actor) => {
        const manager = requireEntityManager(db);
        const repository = manager.getRepository(ApplicationEntity);
        const entity = await repository.findOne({
          where: { id },
          lock: { mode: "pessimistic_write" },
        });
        if (!entity) {
          const { code, message } = APPLICATION_NOT_FOUND;
          throwError(404, code, message);
        }
        if (entity.revision !== expectedRevision) {
          const { code, message } = APPLICATION_LIFECYCLE_ERRORS.CONFLICT;
          throwError(409, code, message);
        }
        if (!APPLICATION_TRANSITIONS[entity.status]?.includes(status)) {
          const { code, message } = APPLICATION_LIFECYCLE_ERRORS.INVALID;
          throwError(422, code, message);
        }
        if (status === ApplicationStatus.READY_FOR_REVIEW) {
          const count = await manager.getRepository(DocumentEntity).countBy({
            applicationId: id,
            type: DocumentType.BORROWER,
            status: DocumentStatus.STORED,
          });
          if (!count) {
            const { code, message } =
              APPLICATION_LIFECYCLE_ERRORS.EVIDENCE_REQUIRED;
            throwError(422, code, message);
          }
        }
        const from = entity.status;
        const revision = entity.revision + 1;
        await repository.update(
          { id },
          { status, revision, updatedAt: new Date() },
        );
        await recordAuditEvent({
          db,
          actor,
          action: "application.status_changed",
          resourceId: id,
          details: { from, to: status, revision, reason },
        });
        const updated = await repository.findOneByOrFail({ id });
        const application = mapApplication(updated);
        return application;
      },
    });
    return result;
  };
  return { list, find, create, transition };
};
export default createApplicationRepository;
