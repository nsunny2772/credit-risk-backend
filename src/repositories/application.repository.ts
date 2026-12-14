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
import type { Identity, OrganizationRole } from "@models/underwriting.model";
import { recordAuditEvent } from "@repositories/audit.repository";
import type { AppDatabase } from "@repositories/borrower.repository";
import { ApplicationEntity } from "@src/entities/application.entity";
import { MembershipEntity } from "@src/entities/membership.entity";
import { OrganizationEntity } from "@src/entities/organization.entity";
import type {
  TransitionApplicationInput,
  CreateOrganizationInput,
  ApplicationListInput,
  ApplicationSelectionInput,
  CreateApplicationInput,
} from "@src/types/repository.types";
import createTenantService from "@services/tenant.service";
import { requireEntityManager } from "@utils/entity-manager";
import { throwError } from "@utils/throw-error";

const { APPLICATION_NOT_FOUND, REQUEST_KEY_CONFLICT } = APPLICATION_ERRORS;
const readRoles: OrganizationRole[] = [
  "owner",
  "admin",
  "analyst",
  "reviewer",
  "viewer",
];
const writeRoles: OrganizationRole[] = ["owner", "admin", "analyst"];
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
  const tenants = createTenantService(database);
  const organizations = async (identity: Identity) => {
    const result = await tenants.session({
      identity: identity,
      organizationId: "",
      run: async (db) => {
        const rows = await requireEntityManager(db)
          .getRepository(OrganizationEntity)
          .createQueryBuilder("organization")
          .innerJoin(
            MembershipEntity,
            "membership",
            "membership.organizationId = organization.id",
          )
          .select("organization.id", "id")
          .addSelect("organization.name", "name")
          .addSelect("membership.role", "role")
          .where("membership.subject = :subject", { subject: identity.subject })
          .andWhere("membership.active = :active", { active: true })
          .orderBy("organization.name", "ASC")
          .addOrderBy("organization.id", "ASC")
          .limit(100)
          .getRawMany<{
            id: string;
            name: string;
            role: OrganizationRole;
          }>();
        return rows;
      },
    });
    return result;
  };
  const createOrganization = async ({
    identity,
    name,
  }: CreateOrganizationInput) => {
    const id = uuid();
    const result = await tenants.session({
      identity: identity,
      organizationId: id,
      run: async (db) => {
        const manager = requireEntityManager(db);
        await manager
          .getRepository(OrganizationEntity)
          .insert({ id, name, createdBy: identity.subject });
        await manager.getRepository(MembershipEntity).insert({
          organizationId: id,
          subject: identity.subject,
          role: "owner",
        });
        await recordAuditEvent({
          db,
          actor: { ...identity, organizationId: id, role: "owner" },
          action: "organization_created",
          resourceId: id,
        });
        return { id, name, role: "owner" as const };
      },
    });
    return result;
  };
  const list = async ({
    identity,
    organizationId,
    after,
  }: ApplicationListInput) => {
    const result = await tenants.authorized({
      identity: identity,
      organizationId: organizationId,
      allowed: readRoles,
      run: async (db) => {
        const rows = await requireEntityManager(db)
          .getRepository(ApplicationEntity)
          .find({
            where: {
              organizationId,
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
  const find = async ({
    identity,
    organizationId,
    id,
  }: ApplicationSelectionInput) => {
    const result = await tenants.authorized({
      identity: identity,
      organizationId: organizationId,
      allowed: readRoles,
      run: async (db) => {
        const entity = await requireEntityManager(db)
          .getRepository(ApplicationEntity)
          .findOneBy({ organizationId, id });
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
    organizationId,
    input,
    requestKey,
  }: CreateApplicationInput) => {
    const result = await tenants.authorized({
      identity: identity,
      organizationId: organizationId,
      allowed: writeRoles,
      run: async (db, actor) => {
        const hash = createHash("sha256")
          .update(JSON.stringify(input))
          .digest("hex");
        await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
          `${organizationId}:${identity.subject}:${requestKey}`,
        ]);
        const applications =
          requireEntityManager(db).getRepository(ApplicationEntity);
        const previous = await applications.findOneBy({
          organizationId,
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
          organizationId,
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
        const entity = await applications.findOneByOrFail({
          organizationId,
          id,
        });
        const application = mapApplication(entity);
        return application;
      },
    });
    return result;
  };
  const transition = async ({
    identity,
    organizationId,
    id,
    status,
    expectedRevision,
    reason,
  }: TransitionApplicationInput) => {
    const result = await tenants.authorized({
      identity,
      organizationId,
      allowed: writeRoles,
      run: async (db, actor) => {
        const manager = requireEntityManager(db);
        const repository = manager.getRepository(ApplicationEntity);
        const entity = await repository.findOne({
          where: { organizationId, id },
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
            organizationId,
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
          { organizationId, id },
          { status, revision, updatedAt: new Date() },
        );
        await recordAuditEvent({
          db,
          actor,
          action: "application.status_changed",
          resourceId: id,
          details: { from, to: status, revision, reason },
        });
        const updated = await repository.findOneByOrFail({
          organizationId,
          id,
        });
        const application = mapApplication(updated);
        return application;
      },
    });
    return result;
  };
  return { organizations, createOrganization, list, find, create, transition };
};
export default createApplicationRepository;
