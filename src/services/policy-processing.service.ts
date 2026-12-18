import { In, IsNull, LessThan, Not } from "typeorm";

import {
  PolicyProcessingStatus,
  PolicyProcessingStep,
} from "@constants/policy-processing.constants";
import {
  POLICY_PROCESSING_ERRORS,
  POLICY_QUEUE,
} from "@constants/policy-queue.constants";
import { POLICY_CLASSIFICATION } from "@constants/policy-classification.constants";
import { PolicyDocument } from "@models/policy-document.model";
import type { DocumentRepository } from "@repositories/document.repository";
import {
  inspectPolicyPdf,
  InvalidPolicyPdfError,
} from "@services/pdf-inspection.service";
import { partitionPolicyPages } from "@services/policy-classification.service";
import { savePolicyManifest } from "@services/policy-artifacts.service";
import { readPolicySource } from "@services/policy-source.service";

export const createPolicyProcessingService = (
  repository: DocumentRepository,
  bucket: string,
  region: string,
) => {
  const findRecoverable = () =>
    repository.transaction((manager) =>
      repository.find({
        manager,
        entity: PolicyDocument,
        options: {
          where: [
            {
              uploadedAt: Not(IsNull()),
              processStatus: PolicyProcessingStatus.PENDING,
              currentStep: IsNull(),
            },
            {
              uploadedAt: Not(IsNull()),
              processStatus: PolicyProcessingStatus.PENDING,
              currentStep: In([
                PolicyProcessingStep.VALIDATION,
                PolicyProcessingStep.INSPECTION,
              ]),
            },
            {
              uploadedAt: Not(IsNull()),
              processStatus: PolicyProcessingStatus.PROCESSING,
              currentStep: In([
                PolicyProcessingStep.VALIDATION,
                PolicyProcessingStep.INSPECTION,
              ]),
              processingStartedAt: LessThan(
                new Date(Date.now() - POLICY_QUEUE.STALE_AFTER_MS),
              ),
            },
          ],
          order: { createdAt: "ASC" },
          take: 100,
        },
      }),
    );

  const update = (id: string, data: Partial<PolicyDocument>) =>
    repository.transaction((manager) =>
      repository.save({
        manager,
        entity: PolicyDocument,
        data: { id, ...data },
      }),
    );

  const processDocument = async (id: string, finalAttempt: boolean) => {
    const document = await repository.transaction(async (manager) => {
      const found = await repository.findOne({
        manager,
        entity: PolicyDocument,
        options: { where: { id }, lock: { mode: "pessimistic_write" } },
      });
      if (
        !found?.uploadedAt ||
        ![
          PolicyProcessingStatus.PENDING,
          PolicyProcessingStatus.PROCESSING,
        ].includes(found.processStatus as PolicyProcessingStatus) ||
        (found.currentStep &&
          ![
            PolicyProcessingStep.VALIDATION,
            PolicyProcessingStep.INSPECTION,
          ].includes(found.currentStep))
      )
        return null;
      if (
        found.processStatus === PolicyProcessingStatus.PROCESSING &&
        found.processingStartedAt &&
        Date.now() - found.processingStartedAt.getTime() <
          POLICY_QUEUE.STALE_AFTER_MS
      )
        return null;
      found.processStatus = PolicyProcessingStatus.PROCESSING;
      found.currentStep = PolicyProcessingStep.VALIDATION;
      found.processingStartedAt = new Date();
      found.processingCompletedAt = null;
      found.processingError = null;
      found.progressPercentage = 0;
      found.processedPages = 0;
      return repository.save({ manager, entity: PolicyDocument, data: found });
    });
    if (!document) return;
    try {
      const content = await readPolicySource(document, bucket, region);
      await update(id, { currentStep: PolicyProcessingStep.INSPECTION });
      const result = await inspectPolicyPdf({
        content,
        onProgress: async ({ pageCount, processedPages }) => {
          await update(id, {
            pageCount,
            processedPages,
            progressPercentage: Math.floor(
              (POLICY_QUEUE.INSPECTION_PROGRESS_MAX * processedPages) /
                pageCount,
            ),
          });
        },
      });
      const ranges = partitionPolicyPages(result.pageCount);
      await savePolicyManifest({
        bucket,
        region,
        sourceKey: document.storageKey,
        manifest: {
          schemaVersion: POLICY_CLASSIFICATION.MANIFEST_VERSION,
          documentId: id,
          sourceSha256: document.sha256,
          pageCount: result.pageCount,
          pages: result.pages,
          ranges,
        },
      });
      await update(id, {
        pageCount: result.pageCount,
        processedPages: result.pageCount,
        progressPercentage: POLICY_QUEUE.INSPECTION_PROGRESS_MAX,
        currentStep: PolicyProcessingStep.EXTRACTION,
        processStatus: PolicyProcessingStatus.PENDING,
      });
      return result;
    } catch (error) {
      const permanent = error instanceof InvalidPolicyPdfError;
      const failed = permanent || finalAttempt;
      await update(id, {
        processStatus: failed
          ? PolicyProcessingStatus.FAILED
          : PolicyProcessingStatus.PENDING,
        processingCompletedAt: failed ? new Date() : null,
        processingError: permanent
          ? error.message
          : POLICY_PROCESSING_ERRORS.PROCESSING_FAILED,
      });
      if (permanent) throw error;
      throw new Error(POLICY_PROCESSING_ERRORS.PROCESSING_FAILED, {
        cause: error,
      });
    }
  };
  return { findRecoverable, processDocument };
};
