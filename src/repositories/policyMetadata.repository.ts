import { v5 as uuid, v4 as randomId } from "uuid";
import { IsNull, Not } from "typeorm";

import { DocumentRemovalEntity } from "@src/entities/documentRemoval.entity";
import { PolicyMetadataEntity } from "@src/entities/policyMetadata.entity";
import { DocumentEntity } from "@src/entities/document.entity";
import { PolicyExtractionEntity } from "@src/entities/policyExtraction.entity";
import { PolicyVersionEntity } from "@src/entities/policyVersion.entity";
import { ProcessingEntity } from "@src/entities/processing.entity";
import {
  MetadataStatus,
  POLICY_METADATA_VERSION,
  METADATA_FIELDS,
  METADATA_ERRORS,
  METADATA_ATTEMPT_LEASE_MS,
} from "@constants/policy-metadata.constants";
import { ProcessingStatus } from "@constants/job.constants";
import { DocumentType, DocumentStatus } from "@models/document.model";
import createTenantService from "@services/tenant.service";
import type {
  MetadataSelection,
  MetadataOperation,
  MetadataRepositoryDependencies,
  MetadataSaveInput,
  MetadataFailureInput,
} from "@src/types/policy-metadata.types";
import { policyProductCodes } from "@utils/policy-applicability";
import { metadataValues } from "@utils/policy-metadata";
import { requireEntityManager } from "@utils/entity-manager";
import { recordAuditEvent } from "@repositories/audit.repository";
import { throwError } from "@utils/throw-error";

const { NOT_READY, CONFLICT } = METADATA_ERRORS;
const createMetadataRepository = ({
  database,
}: MetadataRepositoryDependencies) => {
  const sessions = createTenantService(database);
  const run = async <T>({ input, operation }: MetadataOperation<T>) => {
    if (input.background) {
      const result = await sessions.session({
        identity: { subject: "background-worker" },
        organizationId: input.organizationId,
        run: operation,
      });
      return result;
    }
    const result = await sessions.authorized({
      identity: input.identity,
      organizationId: input.organizationId,
      allowed: ["owner", "admin", "analyst", "reviewer"],
      run: operation,
    });
    return result;
  };
  const source = async (input: MetadataSelection) => {
    const result = await run({
      input: input,
      operation: async (db) => {
        const manager = requireEntityManager(db);
        const document = await manager.getRepository(DocumentEntity).findOneBy({
          organizationId: input.organizationId,
          id: input.id,
          type: DocumentType.POLICY,
          status: DocumentStatus.STORED,
        });
        const extraction = await manager
          .getRepository(PolicyExtractionEntity)
          .findOne({
            where: {
              organizationId: input.organizationId,
              documentId: input.id,
              normalizedKey: Not(IsNull()),
            },
            order: { requestedAt: "DESC" },
          });
        if (!document || !extraction) {
          const { code, message } = NOT_READY;
          throwError(409, code, message);
        }
        const processing = await manager
          .getRepository(ProcessingEntity)
          .findOneBy({
            organizationId: input.organizationId,
            documentId: input.id,
            policyVersionId: extraction.policyVersionId,
          });
        const metadata = await manager
          .getRepository(PolicyMetadataEntity)
          .findOneBy({
            organizationId: input.organizationId,
            documentId: input.id,
            metadataVersion: POLICY_METADATA_VERSION,
          });
        const policy = await manager
          .getRepository(PolicyVersionEntity)
          .findOneByOrFail({
            organizationId: input.organizationId,
            id: extraction.policyVersionId,
          });
        const removed = await manager
          .getRepository(DocumentRemovalEntity)
          .existsBy({
            organizationId: input.organizationId,
            documentId: input.id,
          });
        return { document, extraction, metadata, processing, policy, removed };
      },
    });
    return result;
  };
  const claim = async (input: MetadataSelection) => {
    const upstream = await source(input);
    const result = await run({
      input: input,
      operation: async (db) => {
        const manager = requireEntityManager(db);
        const repository = manager.getRepository(PolicyMetadataEntity);
        const id = uuid(
          `${input.id}:${POLICY_METADATA_VERSION}`,
          input.organizationId,
        );
        await repository
          .createQueryBuilder()
          .insert()
          .values({
            id,
            organizationId: input.organizationId,
            documentId: input.id,
            policyVersionId: upstream.extraction.policyVersionId,
            extractionId: upstream.extraction.id,
            metadataVersion: POLICY_METADATA_VERSION,
            sourceSha256: upstream.document.sha256,
          })
          .orIgnore()
          .execute();
        const record = await repository.findOne({
          where: { organizationId: input.organizationId, id },
          lock: { mode: "pessimistic_write" },
        });
        const removed = await manager
          .getRepository(DocumentRemovalEntity)
          .existsBy({
            organizationId: input.organizationId,
            documentId: input.id,
          });
        if (removed) return null;
        if (
          !record ||
          record.sourceSha256 !== upstream.document.sha256 ||
          record.extractionId !== upstream.extraction.id
        ) {
          const { code, message } = CONFLICT;
          throwError(409, code, message);
        }
        if (
          [MetadataStatus.READY, MetadataStatus.REVIEW_REQUIRED].includes(
            record.status,
          )
        )
          return null;
        if (
          record.status === MetadataStatus.PROCESSING &&
          Date.now() - record.updatedAt.getTime() < METADATA_ATTEMPT_LEASE_MS
        ) {
          const { code, message } = CONFLICT;
          throwError(503, code, message);
        }
        const token = randomId();
        await repository.update(
          { organizationId: input.organizationId, id },
          {
            status: MetadataStatus.PROCESSING,
            attemptToken: token,
            errorCode: null,
            updatedAt: new Date(),
          },
        );
        return { ...record, attemptToken: token };
      },
    });
    return result;
  };
  const markLlmAttempted = async (input: MetadataSelection) => {
    const result = await run({
      input: input,
      operation: async (db) => {
        const updated = await requireEntityManager(db)
          .getRepository(PolicyMetadataEntity)
          .update(
            {
              organizationId: input.organizationId,
              documentId: input.id,
              metadataVersion: POLICY_METADATA_VERSION,
              llmAttempted: false,
            },
            { llmAttempted: true },
          );
        return updated.affected === 1;
      },
    });
    return result;
  };
  const save = async (input: MetadataSaveInput) => {
    const result = await run({
      input: input,
      operation: async (db) => {
        const manager = requireEntityManager(db);
        const repository = manager.getRepository(PolicyMetadataEntity);
        const record = await repository.findOne({
          where: {
            organizationId: input.organizationId,
            documentId: input.id,
            metadataVersion: POLICY_METADATA_VERSION,
          },
          lock: { mode: "pessimistic_write" },
        });
        const currentPolicy = await manager
          .getRepository(PolicyVersionEntity)
          .findOneBy({ organizationId: input.organizationId, id: input.id });
        if (
          currentPolicy &&
          !["draft", "correction_requested"].includes(currentPolicy.status)
        ) {
          const { code, message } = CONFLICT;
          throwError(409, code, message);
        }
        if (
          !record ||
          (record.status === MetadataStatus.READY &&
            !(
              input.review && currentPolicy?.status === "correction_requested"
            )) ||
          (input.review
            ? record.revision !== input.review.revision
            : record.attemptToken !== input.token)
        ) {
          const { code, message } = CONFLICT;
          throwError(409, code, message);
        }
        const extraction = await manager
          .getRepository(PolicyExtractionEntity)
          .findOneByOrFail({
            organizationId: input.organizationId,
            id: record.extractionId,
            documentId: input.id,
            policyVersionId: record.policyVersionId,
          });
        const values = input.correctedValues ?? metadataValues(input.extracted);
        const issues = METADATA_FIELDS.flatMap((field) =>
          input.extracted[field].issues.map((issue) => `${field}:${issue}`),
        );
        const confirmed =
          record.extractionConfirmed || input.extractionConfirmed === true;
        if (
          extraction.quality?.status !== ProcessingStatus.PARSED &&
          !confirmed
        )
          issues.push("EXTRACTION_REVIEW_REQUIRED");
        const version = await manager
          .getRepository(PolicyVersionEntity)
          .findOneByOrFail({
            organizationId: input.organizationId,
            id: record.policyVersionId,
          });
        if (values.policyReference && values.version) {
          await db.query(
            "SELECT pg_advisory_xact_lock(hashtextextended($1,0))",
            [
              `metadata:${input.organizationId}:${values.policyReference}:${values.version}`,
            ],
          );
          const duplicate = await manager
            .getRepository(PolicyVersionEntity)
            .findOneBy({
              organizationId: input.organizationId,
              policyKey: values.policyReference,
              version: values.version,
            });
          if (duplicate && duplicate.id !== version.id)
            issues.push("DUPLICATE_POLICY_VERSION");
        }
        const status = issues.length
          ? MetadataStatus.REVIEW_REQUIRED
          : MetadataStatus.READY;
        await repository.update(
          { organizationId: input.organizationId, id: record.id },
          {
            extracted: record.extracted ?? input.extracted,
            values,
            issues,
            extractionConfirmed: confirmed,
            status,
            revision: record.revision + 1,
            attemptToken: null,
            errorCode: null,
            updatedAt: new Date(),
          },
        );
        const actor = {
          subject: input.background
            ? "background-worker"
            : input.identity.subject,
          organizationId: input.organizationId,
          role: "admin" as const,
        };
        if (status === MetadataStatus.READY) {
          const {
            title,
            policyReference,
            version: label,
            loanProduct,
          } = values;
          if (!title || !policyReference || !label || !loanProduct) {
            const { code, message } = CONFLICT;
            throwError(409, code, message);
          }
          await manager.getRepository(PolicyVersionEntity).update(
            {
              organizationId: input.organizationId,
              id: record.policyVersionId,
            },
            {
              title,
              policyKey: policyReference,
              version: label,
              productCode: loanProduct,
              productCodes: policyProductCodes(loanProduct),
              status: "draft",
            },
          );
        }
        await manager.getRepository(ProcessingEntity).update(
          { organizationId: input.organizationId, documentId: input.id },
          {
            status:
              status === MetadataStatus.READY
                ? ProcessingStatus.PARSED
                : ProcessingStatus.REVIEW_REQUIRED,
            updatedAt: new Date(),
          },
        );
        await recordAuditEvent({
          db,
          actor,
          action: input.review
            ? "policy_metadata.corrected"
            : "policy_metadata.extracted",
          resourceId: record.id,
          details: {
            documentId: input.id,
            metadataVersion: POLICY_METADATA_VERSION,
            status,
            ...(input.review
              ? {
                  original: record.extracted,
                  previous: record.values,
                  corrected: values,
                  reason: input.review.reason,
                  operatorVerified: false,
                }
              : {
                  fields: METADATA_FIELDS.filter(
                    (field) => values[field] !== null,
                  ),
                  llmAttempted: record.llmAttempted,
                }),
          },
        });
        if (status === MetadataStatus.READY)
          await recordAuditEvent({
            db,
            actor,
            action: input.review
              ? "policy_metadata.confirmed"
              : "policy_metadata.automatically_accepted",
            resourceId: record.id,
          });
        const saved = await repository.findOneByOrFail({
          organizationId: input.organizationId,
          id: record.id,
        });
        return saved;
      },
    });
    return result;
  };
  const fail = async (input: MetadataFailureInput) => {
    await run({
      input: input,
      operation: async (db) => {
        const manager = requireEntityManager(db);
        const updated = await manager
          .getRepository(PolicyMetadataEntity)
          .update(
            {
              organizationId: input.organizationId,
              documentId: input.id,
              metadataVersion: POLICY_METADATA_VERSION,
              status: MetadataStatus.PROCESSING,
              attemptToken: input.token,
            },
            {
              status: MetadataStatus.FAILED,
              errorCode: "METADATA_PROCESSING_FAILED",
              attemptToken: null,
              updatedAt: new Date(),
            },
          );
        if (!updated.affected) return;
        await recordAuditEvent({
          db,
          actor: {
            subject: input.background
              ? "background-worker"
              : input.identity.subject,
            organizationId: input.organizationId,
            role: "admin",
          },
          action: "policy_metadata.failed",
          resourceId: input.id,
        });
      },
    });
  };
  return { source, claim, markLlmAttempted, save, fail };
};
export default createMetadataRepository;
