import { randomUUID } from "node:crypto";

import { IsNull, Not } from "typeorm";

import { POLICY_ASSEMBLY } from "@constants/policy-assembly.constants";
import { POLICY_EXTRACTION } from "@constants/policy-extraction.constants";
import { POLICY_QUEUE } from "@constants/policy-queue.constants";
import { DOCUMENT_ERRORS } from "@constants/document-errors.constants";
import {
  PolicyProcessingStatus,
  PolicyProcessingStep,
} from "@constants/policy-processing.constants";
import { PolicyDocument } from "@models/policy-document.model";
import { enqueuePolicyInspection } from "@services/policy-queue.service";
import type { DocumentRepository } from "@repositories/document.repository";
import type {
  PolicyDocumentStorage,
  PolicyUploadInput,
} from "@src/types/policy-document.types";
import {
  documentIdSchema,
  policyUploadMetadataSchema,
} from "@validations/policy-document.schema";
import { throwError } from "@utils/throw-error";

const createPolicyDocumentService = (
  repository: DocumentRepository,
  storage: PolicyDocumentStorage,
  redisUrl: string,
) => {
  const listPolicyDocuments = async () => {
    const documents = await repository.transaction(async (manager) => {
      const result = await repository.find({
        manager,
        entity: PolicyDocument,
        options: {
          where: { uploadedAt: Not(IsNull()) },
          order: { createdAt: "DESC" },
          take: 100,
        },
      });
      return result;
    });
    return documents.map(
      ({
        id,
        policyId,
        title,
        version,
        originalName,
        processStatus,
        currentStep,
        progressPercentage,
        createdAt,
        uploadedAt,
      }) => ({
        id,
        policyId,
        title,
        version,
        originalName,
        processStatus,
        currentStep,
        progressPercentage,
        createdAt,
        uploadedAt,
      }),
    );
  };

  const uploadPolicyDocument = async ({
    metadata: input,
  }: PolicyUploadInput) => {
    if (!repository.available) {
      const { code, message } = DOCUMENT_ERRORS.DATABASE_NOT_CONFIGURED;
      throwError(503, code, message);
    }
    const metadata = policyUploadMetadataSchema.safeParse(input);
    if (!metadata.success) {
      const { code, message } = DOCUMENT_ERRORS.INVALID_UPLOAD_METADATA;
      throwError(400, code, message);
    }
    const { originalName, fileSize, sha256 } = metadata.data;
    const id = randomUUID();
    const policyId = randomUUID();
    const key = "policies/" + policyId + "/versions/" + id + "/original.pdf";
    const uploadUrl = await storage.createUploadUrl({ key, fileSize, sha256 });
    await repository.transaction(async (manager) => {
      await repository.save({
        manager,
        entity: PolicyDocument,
        data: {
          id,
          policyId,
          version: 1,
          title: originalName.slice(0, -4).slice(0, 200) || "Policy document",
          originalName,
          fileSize,
          sha256,
          storageBucket: storage.bucket,
          storageKey: key,
          pageCount: null,
          uploadedAt: null,
        },
      });
    });
    return {
      documentId: id,
      policyId,
      uploadUrl,
      expiresInSeconds: 300,
      headers: {
        "Content-Type": "application/pdf",
        "x-amz-checksum-sha256": Buffer.from(sha256, "hex").toString("base64"),
        "If-None-Match": "*",
      },
    };
  };

  const completePolicyDocumentUpload = async (documentId: string) => {
    if (!documentIdSchema.safeParse(documentId).success) {
      const { code, message } = DOCUMENT_ERRORS.INVALID_DOCUMENT_ID;
      throwError(400, code, message);
    }
    const document = await repository.transaction(async (manager) => {
      const found = await repository.findOne({
        manager,
        entity: PolicyDocument,
        options: { where: { id: documentId } },
      });
      return found;
    });
    if (!document) {
      const { code, message } = DOCUMENT_ERRORS.DOCUMENT_NOT_FOUND;
      throwError(404, code, message);
    }
    if (!document.uploadedAt) {
      if (!document.fileSize) {
        const { code, message } = DOCUMENT_ERRORS.UPLOAD_NOT_READY;
        throwError(409, code, message);
      }
      await storage.verifyUpload({
        key: document.storageKey,
        fileSize: document.fileSize,
        sha256: document.sha256,
      });
    }
    const result = await repository.transaction(async (manager) => {
      const locked = await repository.findOne({
        manager,
        entity: PolicyDocument,
        options: {
          where: { id: documentId },
          lock: { mode: "pessimistic_write" },
        },
      });
      if (!locked) {
        const { code, message } = DOCUMENT_ERRORS.DOCUMENT_NOT_FOUND;
        throwError(404, code, message);
      }
      if (locked.uploadedAt) return locked;
      locked.uploadedAt = new Date();
      locked.processStatus = PolicyProcessingStatus.PENDING;
      const saved = await repository.save({
        manager,
        entity: PolicyDocument,
        data: locked,
      });
      return saved;
    });
    if (
      result.processStatus === PolicyProcessingStatus.PENDING &&
      !result.currentStep
    ) {
      await enqueuePolicyInspection(redisUrl, result.id);
    }
    return {
      documentId: result.id,
      policyId: result.policyId,
      uploadedAt: result.uploadedAt,
      processStatus: result.processStatus,
    };
  };

  const retryPolicyDocument = async (documentId: string) => {
    if (!documentIdSchema.safeParse(documentId).success) {
      const { code, message } = DOCUMENT_ERRORS.INVALID_DOCUMENT_ID;
      throwError(400, code, message);
    }
    const resumeStep = await repository.transaction(async (manager) => {
      const document = await repository.findOne({
        manager,
        entity: PolicyDocument,
        options: {
          where: { id: documentId },
          lock: { mode: "pessimistic_write" },
        },
      });
      if (!document) {
        const { code, message } = DOCUMENT_ERRORS.DOCUMENT_NOT_FOUND;
        throwError(404, code, message);
      }
      if (
        !document.uploadedAt ||
        document.processStatus !== PolicyProcessingStatus.FAILED ||
        !document.currentStep ||
        ![
          PolicyProcessingStep.VALIDATION,
          PolicyProcessingStep.INSPECTION,
          PolicyProcessingStep.EXTRACTION,
          PolicyProcessingStep.ASSEMBLY,
          PolicyProcessingStep.CHUNKING,
        ].includes(document.currentStep)
      ) {
        const { code, message } = DOCUMENT_ERRORS.DOCUMENT_NOT_RETRYABLE;
        throwError(409, code, message);
      }
      const resumeStep =
        document.currentStep === PolicyProcessingStep.EXTRACTION ||
        document.currentStep === PolicyProcessingStep.ASSEMBLY ||
        document.currentStep === PolicyProcessingStep.CHUNKING
          ? document.currentStep
          : null;
      document.processStatus = PolicyProcessingStatus.PENDING;
      document.currentStep = resumeStep;
      document.progressPercentage =
        resumeStep === PolicyProcessingStep.CHUNKING
          ? POLICY_ASSEMBLY.PROGRESS_END
          : resumeStep === PolicyProcessingStep.ASSEMBLY
            ? POLICY_EXTRACTION.PROGRESS_END
            : resumeStep === PolicyProcessingStep.EXTRACTION
              ? POLICY_QUEUE.INSPECTION_PROGRESS_MAX
              : 0;
      document.processedPages =
        resumeStep === PolicyProcessingStep.EXTRACTION
          ? (document.pageCount ?? 0)
          : 0;
      document.processingStartedAt = null;
      document.processingCompletedAt = null;
      document.processingError = null;
      await repository.save({
        manager,
        entity: PolicyDocument,
        data: document,
      });
      return resumeStep;
    });
    const queued = resumeStep
      ? false
      : await enqueuePolicyInspection(redisUrl, documentId);
    return {
      documentId,
      processStatus: PolicyProcessingStatus.PENDING,
      queued,
    };
  };

  return {
    listPolicyDocuments,
    uploadPolicyDocument,
    completePolicyDocumentUpload,
    retryPolicyDocument,
  };
};

export type PolicyDocumentService = ReturnType<
  typeof createPolicyDocumentService
>;
export default createPolicyDocumentService;
