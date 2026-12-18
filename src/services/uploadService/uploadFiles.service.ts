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
    documentId,
    stage,
    status,
  }: {
    documentId: string;
    stage: DocumentProgressStage;
    status: DocumentStageStatus;
  }) => {
    await progress?.update({
      payload: { documentId },
      update: { stage, status },
    });
  };
  const enqueueDocument = async ({ identity, id }: DocumentSelection) => {
    const context = { identity, documentId: id };
    const payload = await processingRepository.getPayload(context);
    await producer.enqueuePolicyDocument(payload);
    await processingRepository.markQueued(context);
    await mark({
      documentId: id,
      stage: DocumentProgressStage.QUEUED,
      status: DocumentStageStatus.COMPLETED,
    });
  };
  const initializeUpload = async ({
    identity,
    input,
    key,
  }: InitializeUploadInput) => {
    await repository.access({ identity });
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
      await repository.complete({ identity, id });
      await mark({
        documentId: id,
        stage: DocumentProgressStage.UPLOADED,
        status: DocumentStageStatus.COMPLETED,
      });
      await enqueueDocument({ identity, id });
      const currentDocument = await repository.find({ identity, id });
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
        documentId: id,
        status: "HEAD_UNAVAILABLE",
      });
    }
    if (exists) {
      await verifyDocumentObject({ document, storage });
      const completedDocument = await repository.complete({
        identity,
        id,
      });
      await mark({
        documentId: id,
        stage: DocumentProgressStage.UPLOADED,
        status: DocumentStageStatus.COMPLETED,
      });
      await enqueueDocument({
        identity,
        id: completedDocument.id,
      });
      const currentDocument = await repository.find({
        identity,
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
        sha256: sha256,
      },
    });
    await mark({
      documentId: id,
      stage: DocumentProgressStage.UPLOADED,
      status: DocumentStageStatus.PROCESSING,
    });
    logger.info("document_upload", {
      operation: "initialize",
      documentId: id,
      policyId: policyKey,
      policyVersionId: id,
      s3Key: objectKey,
      status: DocumentUploadStatus.UPLOAD_PENDING,
    });
    return { ...publicDocument(document), upload };
  };
  const completeUpload = async ({ identity, id }: DocumentSelection) => {
    const document = await repository.find({
      identity,
      id,
      write: true,
    });
    await verifyDocumentObject({ document, storage });
    const stored = await repository.complete({ identity, id });
    await mark({
      documentId: id,
      stage: DocumentProgressStage.UPLOADED,
      status: DocumentStageStatus.COMPLETED,
    });
    logger.info("document_upload", {
      operation: "complete",
      documentId: id,
      policyVersionId: document.type === DocumentType.POLICY ? id : null,
      s3Key: document.objectKey,
      status: DocumentUploadStatus.UPLOADED,
    });
    await enqueueDocument({ identity, id: stored.id });
    const currentDocument = await repository.find({
      identity,
      id: stored.id,
    });
    const result = publicDocument(currentDocument);
    return result;
  };
  return { initializeUpload, completeUpload };
};
export default createUploadService;
