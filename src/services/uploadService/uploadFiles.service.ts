import {
  DocumentProgressStage,
  DocumentStageStatus,
} from "@constants/document-progress.constants";
import { DOCUMENT_ERRORS } from "@constants/upload-document.constants";
import {
  publicDocument,
  DocumentStatus,
  DocumentType,
  DocumentUploadStatus,
  type InitializeUploadInput,
  type DocumentSelection,
} from "@models/document.model";
import { verifyDocumentObject } from "@utils/verify-document-object";
import type { UploadServiceDependencies } from "@src/types/upload.types";
import { LogLevel } from "@src/types/logger.types";
import { createLogger } from "@utils/logger";
import { AppError } from "@utils/app-error";
import { throwError } from "@utils/throw-error";

const {
  UPLOAD_INITIALIZATION_FAILED,
  STORAGE_NOT_CONFIGURED,
  UPLOAD_KIND_DISABLED,
  STORAGE_MISMATCH,
  STORAGE_UNAVAILABLE,
} = DOCUMENT_ERRORS;

const createUploadService = ({
  repository,
  storage,
  producer,
  processingRepository,
  progress,
}: UploadServiceDependencies) => {
  const logger = createLogger(LogLevel.INFO);
  const mark = async ({
    organizationId,
    documentId,
    stage,
    status,
  }: {
    organizationId: string;
    documentId: string;
    stage: DocumentProgressStage;
    status: DocumentStageStatus;
  }) => {
    await progress?.update({
      payload: { tenantId: organizationId, documentId },
      update: { stage, status },
    });
  };
  const enqueueDocument = async ({
    identity,
    organizationId,
    id,
  }: DocumentSelection) => {
    const context = { identity, organizationId, documentId: id };
    const payload = await processingRepository.getPayload(context);
    await producer.enqueuePolicyDocument(payload);
    await processingRepository.markQueued(context);
    await mark({
      organizationId,
      documentId: id,
      stage: DocumentProgressStage.QUEUED,
      status: DocumentStageStatus.COMPLETED,
    });
  };
  const initializeUpload = async ({
    identity,
    organizationId,
    input,
    key,
  }: InitializeUploadInput) => {
    await repository.access({ identity, organizationId });
    if (!storage.configured) {
      const { code, message } = STORAGE_NOT_CONFIGURED;
      throwError(503, code, message);
    }
    if (input.type !== DocumentType.POLICY) {
      const { code, message } = UPLOAD_KIND_DISABLED;
      throwError(400, code, message);
    }
    const document = await repository.reserve({
      identity,
      organizationId,
      input,
      key,
      namespace: storage.namespace,
    });
    const {
      id,
      objectKey,
      mediaType,
      byteSize,
      sha256,
      policyKey,
      status,
      storageNamespace,
    } = document ?? {};
    if (!document) {
      const { code, message } = UPLOAD_INITIALIZATION_FAILED;
      throwError(500, code, message);
    }
    if (storageNamespace !== storage.namespace) {
      const { code, message } = STORAGE_MISMATCH;
      throwError(503, code, message);
    }
    if (status === DocumentStatus.STORED) {
      await repository.complete({ identity, organizationId, id });
      await mark({
        organizationId,
        documentId: id,
        stage: DocumentProgressStage.UPLOADED,
        status: DocumentStageStatus.COMPLETED,
      });
      await enqueueDocument({ identity, organizationId, id });
      const currentDocument = await repository.find({
        identity,
        organizationId,
        id,
      });
      const result = publicDocument(currentDocument);
      return { ...result, upload: null };
    }
    let exists = false;
    try {
      exists = await storage.objectExists(objectKey);
    } catch (error) {
      const { code } = STORAGE_UNAVAILABLE;
      if (!(error instanceof AppError) || error.code !== code) throw error;
      logger.warn("document_upload", {
        operation: "probe",
        tenantId: organizationId,
        documentId: id,
        status: "HEAD_UNAVAILABLE",
      });
    }
    if (exists) {
      await verifyDocumentObject({ document, storage });
      const completedDocument = await repository.complete({
        identity,
        organizationId,
        id,
      });
      await mark({
        organizationId,
        documentId: id,
        stage: DocumentProgressStage.UPLOADED,
        status: DocumentStageStatus.COMPLETED,
      });
      await enqueueDocument({
        identity,
        organizationId,
        id: completedDocument.id,
      });
      const currentDocument = await repository.find({
        identity,
        organizationId,
        id: completedDocument.id,
      });
      const uploadedDocument = publicDocument(currentDocument);
      return { ...uploadedDocument, upload: null };
    }
    const upload = await storage.createPresignedUploadUrl({
      key: objectKey,
      contentType: mediaType,
      byteSize: byteSize,
      sha256: sha256,
      metadata: {
        documentid: id,
        organizationid: document.organizationId,
        sha256: sha256,
      },
    });
    await mark({
      organizationId,
      documentId: id,
      stage: DocumentProgressStage.UPLOADED,
      status: DocumentStageStatus.PROCESSING,
    });
    logger.info("document_upload", {
      operation: "initialize",
      tenantId: organizationId,
      documentId: id,
      policyId: policyKey,
      policyVersionId: id,
      s3Key: objectKey,
      status: DocumentUploadStatus.UPLOAD_PENDING,
    });
    return { ...publicDocument(document), upload };
  };
  const completeUpload = async ({
    identity,
    organizationId,
    id,
  }: DocumentSelection) => {
    const document = await repository.find({
      identity,
      organizationId,
      id,
      write: true,
    });
    await verifyDocumentObject({ document, storage });
    const stored = await repository.complete({ identity, organizationId, id });
    await mark({
      organizationId,
      documentId: id,
      stage: DocumentProgressStage.UPLOADED,
      status: DocumentStageStatus.COMPLETED,
    });
    logger.info("document_upload", {
      operation: "complete",
      tenantId: organizationId,
      documentId: id,
      policyVersionId: document.type === DocumentType.POLICY ? id : null,
      s3Key: document.objectKey,
      status: DocumentUploadStatus.UPLOADED,
    });
    await enqueueDocument({ identity, organizationId, id: stored.id });
    const currentDocument = await repository.find({
      identity,
      organizationId,
      id: stored.id,
    });
    const result = publicDocument(currentDocument);
    return result;
  };
  return { initializeUpload, completeUpload };
};
export default createUploadService;
