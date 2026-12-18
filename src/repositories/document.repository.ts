import { createHash } from "node:crypto";

import { In, IsNull, MoreThan } from "typeorm";
import { v4 as uuid, v5 as policyId } from "uuid";

import { UUID_NAMESPACE } from "@constants/operator.constants";
import { PolicyChunkRunEntity } from "@src/entities/policyChunkRun.entity";
import { PolicyEmbeddingRunEntity } from "@src/entities/policyEmbeddingRun.entity";
import { DocumentRemovalEntity } from "@src/entities/documentRemoval.entity";
import { PolicyMetadataEntity } from "@src/entities/policyMetadata.entity";
import { ProcessingStatus } from "@constants/job.constants";
import { ChunkRunStatus } from "@constants/chunking.constants";
import { EmbeddingStatus } from "@constants/policy-embedding.constants";
import { MetadataStatus } from "@constants/policy-metadata.constants";
import {
  businessDate,
  policyDisplayStatus,
  versionProducts,
} from "@utils/policy-applicability";
import { DOCUMENT_ERRORS } from "@constants/upload-document.constants";
import { DocumentStatus, DocumentType } from "@models/document.model";
import type {
  DocumentContext,
  DocumentSelection,
  ListDocumentsInput,
} from "@models/document.model";
import { recordAuditEvent } from "@repositories/audit.repository";
import { registerDocumentProcessing } from "@repositories/processing.repository";
import type { AppDatabase } from "@repositories/borrower.repository";
import { ApplicationEntity } from "@src/entities/application.entity";
import { DocumentEntity } from "@src/entities/document.entity";
import { PolicyVersionEntity } from "@src/entities/policyVersion.entity";
import { ProcessingEntity } from "@src/entities/processing.entity";
import type {
  FindDocumentInput,
  ReserveDocumentInput,
  FindWritableDocumentInput,
} from "@src/types/repository.types";
import createSessionService from "@services/session.service";
import { mapDocumentEntity } from "@utils/document-entity";
import { requireEntityManager } from "@utils/entity-manager";
import {
  buildPolicyDocumentKey,
  buildApplicationDocumentKey,
} from "@utils/storage-key";
import { throwError } from "@utils/throw-error";

const {
  DOCUMENT_NOT_FOUND,
  POLICY_REMOVED,
  POLICY_DELETE_BLOCKED,
  APPLICATION_NOT_FOUND,
  REQUEST_KEY_CONFLICT,
  POLICY_VERSION_EXISTS,
  DOCUMENT_CAPACITY,
  DOCUMENT_DUPLICATE,
} = DOCUMENT_ERRORS;
const createDocumentRepository = (database: AppDatabase) => {
  const sessions = createSessionService(database);
  const findRow = async ({ db, id }: FindDocumentInput) => {
    const manager = requireEntityManager(db);
    const document = await manager
      .getRepository(DocumentEntity)
      .findOneBy({ id });
    if (!document) {
      const { code, message } = DOCUMENT_NOT_FOUND;
      throwError(404, code, message);
    }
    const processing = await manager
      .getRepository(ProcessingEntity)
      .findOneBy({ documentId: id });
    const result = mapDocumentEntity({
      document,
      processingStatus: processing?.status,
    });
    return result;
  };
  const access = async (_context: DocumentContext) => {
    await sessions.run({ run: async () => undefined });
  };
  const list = async ({ type, applicationId, after }: ListDocumentsInput) => {
    const result = await sessions.run({
      run: async (db) => {
        const manager = requireEntityManager(db);
        if (type === DocumentType.BORROWER) {
          const application = await manager
            .getRepository(ApplicationEntity)
            .findOneBy({ id: applicationId! });
          if (!application) {
            const { code, message } = APPLICATION_NOT_FOUND;
            throwError(404, code, message);
          }
        }
        const rows = await manager
          .getRepository(DocumentEntity)
          .createQueryBuilder("document")
          .setFindOptions({
            where: {
              type,
              ...(applicationId ? { applicationId } : {}),
              ...(after ? { id: MoreThan(after) } : {}),
            },
            order: { id: "ASC" },
            take: 51,
          })
          .leftJoin(
            DocumentRemovalEntity,
            "removal",
            "removal.documentId=document.id",
          )
          .andWhere("removal.documentId IS NULL")
          .getMany();
        const page = rows.slice(0, 50);
        const processing = page.length
          ? await manager.getRepository(ProcessingEntity).findBy({
              documentId: In(page.map((row) => row.id)),
            })
          : [];
        const statuses = new Map(
          processing.map((row) => [row.documentId, row.status]),
        );
        const metadata = page.length
          ? await manager.getRepository(PolicyMetadataEntity).findBy({
              documentId: In(page.map((document) => document.id)),
            })
          : [];
        const versions = page.length
          ? await manager.getRepository(PolicyVersionEntity).find()
          : [];
        const indexes = page.length
          ? await manager
              .getRepository(PolicyEmbeddingRunEntity)
              .createQueryBuilder("embedding")
              .innerJoin(
                PolicyChunkRunEntity,
                "run",
                "run.id=embedding.chunk_run_id",
              )
              .select("run.document_id", "documentId")
              .addSelect("embedding.status", "status")
              .where("run.document_id IN (:...ids)", {
                ids: page.map((document) => document.id),
              })
              .orderBy("embedding.created_at", "DESC")
              .getRawMany<{ documentId: string; status: string }>()
          : [];
        const documents = page.map((document) => {
          const mapped = mapDocumentEntity({
            document,
            processingStatus: statuses.get(document.id),
          });
          const record = metadata.find(
            (record) => record.documentId === document.id,
          );
          const version = versions.find(
            (version) => version.id === document.id,
          );
          mapped.policyStatus = version?.status ?? null;
          mapped.productCodes = version ? versionProducts(version) : [];
          mapped.effectiveFrom =
            version?.effectiveFrom ?? record?.values?.effectiveFrom ?? null;
          mapped.effectiveTo =
            version?.effectiveTo ?? record?.values?.effectiveUntil ?? null;
          mapped.approvedAt = version?.approvedAt?.toISOString() ?? null;
          mapped.indexingStatus =
            indexes.find((index) => index.documentId === document.id)?.status ??
            "not_started";
          mapped.lifecycleStatus = version
            ? policyDisplayStatus({
                policy: version,
                versions,
                date: businessDate(),
                metadataStatus: record?.status,
                processingStatus:
                  mapped.indexingStatus === "FAILED"
                    ? "FAILED"
                    : statuses.get(document.id),
              })
            : "processing";
          if (!document.uploadFirst) return mapped;
          return {
            ...mapped,
            metadataStatus: record?.status ?? "PENDING",
            title: record?.values?.title ?? document.fileName,
            policyKey:
              record?.status === MetadataStatus.READY
                ? (record.values?.policyReference ?? null)
                : null,
            policyVersion:
              record?.status === MetadataStatus.READY
                ? (record.values?.version ?? null)
                : null,
            productCode:
              record?.status === MetadataStatus.READY
                ? (record.values?.loanProduct ?? null)
                : null,
          };
        });
        return {
          documents,
          nextCursor: rows.length > 50 ? documents.at(-1)!.id : null,
        };
      },
    });
    return result;
  };
  const reserve = async ({
    identity,
    input,
    key,
    namespace,
  }: ReserveDocumentInput) => {
    const result = await sessions.run({
      run: async (db, actor) => {
        await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
          "documents",
        ]);
        const manager = requireEntityManager(db);
        const documents = manager.getRepository(DocumentEntity);
        const hash = createHash("sha256")
          .update(
            JSON.stringify(
              Object.fromEntries(
                Object.entries(input).filter(
                  ([name]) => name !== "uploadFirst",
                ),
              ),
            ),
          )
          .digest("hex");
        const replay = await documents.findOneBy({
          createdBy: identity.subject,
          requestKey: key,
        });
        if (replay) {
          if (replay.requestHash !== hash) {
            const { code, message } = REQUEST_KEY_CONFLICT;
            throwError(409, code, message);
          }
          const existing = await findRow({ db, id: replay.id });
          return existing;
        }
        if (input.type === DocumentType.BORROWER) {
          const application = await manager
            .getRepository(ApplicationEntity)
            .findOneBy({ id: input.applicationId });
          if (!application) {
            const { code, message } = APPLICATION_NOT_FOUND;
            throwError(404, code, message);
          }
        }
        if (input.type === DocumentType.POLICY) {
          const version = await manager
            .getRepository(PolicyVersionEntity)
            .findOneBy({
              policyKey: input.policyKey,
              version: input.policyVersion,
            });
          const original = await documents.findOneBy({
            policyKey: input.policyKey,
            policyVersion: input.policyVersion,
          });
          if (version || original) {
            const { code, message } = POLICY_VERSION_EXISTS;
            throwError(409, code, message);
          }
        }
        const usage = await documents
          .createQueryBuilder("document")
          .select("count(*)", "count")
          .addSelect("coalesce(sum(document.byteSize),0)", "bytes")
          .getRawOne<{
            count: string;
            bytes: string;
          }>();
        if (
          Number(usage?.count ?? 0) >= 500 ||
          Number(usage?.bytes ?? 0) + input.byteSize > 1024 * 1024 * 1024
        ) {
          const { code, message } = DOCUMENT_CAPACITY;
          throwError(409, code, message);
        }
        const applicationId =
          input.type === DocumentType.BORROWER ? input.applicationId : null;
        const policyKey =
          input.type === DocumentType.POLICY ? input.policyKey : null;
        const policyVersion =
          input.type === DocumentType.POLICY ? input.policyVersion : null;
        const productCode =
          input.type === DocumentType.POLICY ? input.productCode : null;
        const duplicate = await documents.findOneBy({
          type: input.type,
          applicationId: applicationId ?? IsNull(),
          documentType: input.documentType,
          policyKey: policyKey ?? IsNull(),
          policyVersion: policyVersion ?? IsNull(),
          productCode: productCode ?? IsNull(),
          sha256: input.sha256,
        });
        if (duplicate) {
          const { code, message } = DOCUMENT_DUPLICATE;
          throwError(409, code, message);
        }
        const id = uuid();
        const objectKey =
          input.type === DocumentType.POLICY
            ? buildPolicyDocumentKey({
                policyId: policyId(input.policyKey, UUID_NAMESPACE),
                versionId: id,
              })
            : buildApplicationDocumentKey({
                applicationId: input.applicationId,
                documentId: id,
              });
        await documents.insert({
          id,
          type: input.type,
          applicationId,
          documentType: input.documentType,
          title: input.title,
          policyKey,
          policyVersion,
          productCode,
          fileName: input.fileName,
          mediaType: input.mediaType,
          byteSize: input.byteSize,
          sha256: input.sha256,
          objectKey,
          uploadFirst: input.type === DocumentType.POLICY && input.uploadFirst,
          storageNamespace: namespace,
          createdBy: identity.subject,
          requestKey: key,
          requestHash: hash,
        });
        await recordAuditEvent({
          db,
          actor,
          action: "document_upload_reserved",
          resourceId: id,
        });
        const document = await findRow({ db, id });
        return document;
      },
    });
    return result;
  };
  const find = async ({ id }: FindWritableDocumentInput) => {
    const result = await sessions.run({
      run: async (db) => {
        const document = await findRow({ db, id });
        return document;
      },
    });
    return result;
  };
  const complete = async ({ id }: DocumentSelection) => {
    const result = await sessions.run({
      run: async (db, actor) => {
        await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
          "document:" + id,
        ]);
        const document = await findRow({ db, id });
        if (document.status === DocumentStatus.STORED) {
          await registerDocumentProcessing({ db, document });
          return document;
        }
        const manager = requireEntityManager(db);
        await manager
          .getRepository(DocumentEntity)
          .update(
            { id, status: DocumentStatus.UPLOAD_PENDING },
            { status: DocumentStatus.STORED, storedAt: new Date() },
          );
        if (document.type === DocumentType.POLICY) {
          const versions = manager.getRepository(PolicyVersionEntity);
          const existing = await versions.findOneBy({
            policyKey: document.policyKey!,
            version: document.policyVersion!,
          });
          if (existing) {
            const { code, message } = POLICY_VERSION_EXISTS;
            throwError(409, code, message);
          }
          await versions.insert({
            id,
            policyKey: document.policyKey!,
            version: document.policyVersion!,
            productCode: document.productCode!,
            title: document.title,
            originalObjectKey: document.objectKey,
            originalSha256: document.sha256,
            createdBy: actor.subject,
          });
        }
        const stored = await findRow({ db, id });
        await registerDocumentProcessing({ db, document: stored });
        await recordAuditEvent({
          db,
          actor,
          action: "document_original_stored",
          resourceId: id,
        });
        return stored;
      },
    });
    return result;
  };
  const assertActive = async ({ id }: DocumentSelection) => {
    await sessions.run({
      run: async (db) => {
        const removed = await requireEntityManager(db)
          .getRepository(DocumentRemovalEntity)
          .existsBy({ documentId: id });
        if (removed) {
          const { code, message } = POLICY_REMOVED;
          throwError(410, code, message);
        }
      },
    });
  };
  const remove = async ({ id }: DocumentSelection) => {
    const result = await sessions.run({
      run: async (db, actor) => {
        const manager = requireEntityManager(db);
        const document = await manager.getRepository(DocumentEntity).findOne({
          where: { id, type: DocumentType.POLICY },
          lock: { mode: "pessimistic_write" },
        });
        if (!document) {
          const { code, message } = DOCUMENT_NOT_FOUND;
          throwError(404, code, message);
        }
        const removals = manager.getRepository(DocumentRemovalEntity);
        if (await removals.existsBy({ documentId: id }))
          return { deleted: true };
        const version = await manager
          .getRepository(PolicyVersionEntity)
          .findOne({
            where: { id },
            lock: { mode: "pessimistic_write" },
          });
        const processing = await manager
          .getRepository(ProcessingEntity)
          .findOne({
            where: { documentId: id },
            lock: { mode: "pessimistic_write" },
          });
        const metadata = await manager
          .getRepository(PolicyMetadataEntity)
          .findOne({
            where: { documentId: id },
            lock: { mode: "pessimistic_write" },
          });
        const chunksActive = await manager
          .getRepository(PolicyChunkRunEntity)
          .existsBy({
            documentId: id,
            status: In([ChunkRunStatus.PENDING, ChunkRunStatus.CHUNKING]),
          });
        const runs = await manager
          .getRepository(PolicyChunkRunEntity)
          .findBy({ documentId: id });
        const embeddingsActive =
          runs.length > 0 &&
          (await manager.getRepository(PolicyEmbeddingRunEntity).existsBy({
            chunkRunId: In(runs.map((run) => run.id)),
            status: In([EmbeddingStatus.PENDING, EmbeddingStatus.EMBEDDING]),
          }));
        if (
          version?.status === "approved" ||
          (processing &&
            ![
              ProcessingStatus.FAILED,
              ProcessingStatus.REVIEW_REQUIRED,
              ProcessingStatus.PARSED,
              ProcessingStatus.CHUNKED,
              ProcessingStatus.PROCESSED,
            ].includes(processing.status)) ||
          metadata?.status === MetadataStatus.PROCESSING ||
          chunksActive ||
          embeddingsActive
        ) {
          const { code, message } = POLICY_DELETE_BLOCKED;
          throwError(409, code, message);
        }
        await removals.insert({
          documentId: id,
          removedBy: actor.subject,
        });
        await recordAuditEvent({
          db,
          actor,
          action: "policy.removed",
          resourceId: id,
          details: { originalRetained: true, operatorVerified: false },
        });
        return { deleted: true };
      },
    });
    return result;
  };
  return { access, list, reserve, find, complete, remove, assertActive };
};
export default createDocumentRepository;
