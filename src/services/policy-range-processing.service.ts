import { In } from "typeorm";

import { POLICY_CLASSIFICATION } from "@constants/policy-classification.constants";
import { POLICY_EXTRACTION } from "@constants/policy-extraction.constants";
import {
  PolicyProcessingStatus,
  PolicyProcessingStep,
} from "@constants/policy-processing.constants";
import {
  POLICY_PROCESSING_ERRORS,
  POLICY_QUEUE,
} from "@constants/policy-queue.constants";
import { PolicyDocument } from "@models/policy-document.model";
import type { DocumentRepository } from "@repositories/document.repository";
import { extractPolicyRange } from "@services/pdf-range.service";
import {
  listCompletedPolicyRanges,
  readPolicyInspectionManifest,
  savePolicyRange,
  validatePolicyRanges,
} from "@services/policy-range-artifacts.service";
import { readPolicySource } from "@services/policy-source.service";
import type { PolicyRangeJob } from "@src/types/policy-extraction.types";

export const createPolicyRangeProcessingService = (
  repository: DocumentRepository,
  bucket: string,
  region: string,
) => {
  const findExtractable = () =>
    repository.transaction((manager) =>
      repository.find({
        manager,
        entity: PolicyDocument,
        options: {
          where: {
            currentStep: PolicyProcessingStep.EXTRACTION,
            processStatus: In([
              PolicyProcessingStatus.PENDING,
              PolicyProcessingStatus.PROCESSING,
            ]),
          },
          order: { createdAt: "ASC" },
          take: 100,
        },
      }),
    );

  const lockedDocument = async (id: string) =>
    repository.transaction(async (manager) => {
      const document = await repository.findOne({
        manager,
        entity: PolicyDocument,
        options: { where: { id }, lock: { mode: "pessimistic_write" } },
      });
      return document;
    });

  const change = async (
    id: string,
    generation: number | undefined,
    failed: boolean,
    completedPages?: number,
  ) =>
    repository.transaction(async (manager) => {
      const document = await repository.findOne({
        manager,
        entity: PolicyDocument,
        options: { where: { id }, lock: { mode: "pessimistic_write" } },
      });
      if (
        !document ||
        document.currentStep !== PolicyProcessingStep.EXTRACTION ||
        ![
          PolicyProcessingStatus.PENDING,
          PolicyProcessingStatus.PROCESSING,
        ].includes(document.processStatus as PolicyProcessingStatus) ||
        (generation !== undefined &&
          document.processingStartedAt?.getTime() !== generation)
      )
        return null;
      if (failed) {
        document.processStatus = PolicyProcessingStatus.FAILED;
        document.processingError = POLICY_PROCESSING_ERRORS.PROCESSING_FAILED;
        document.processingCompletedAt = new Date();
      } else {
        if (document.processStatus === PolicyProcessingStatus.PENDING) {
          document.processStatus = PolicyProcessingStatus.PROCESSING;
          document.processingStartedAt = new Date();
          document.processedPages = 0;
        }
        if (completedPages !== undefined && document.pageCount) {
          document.processedPages = Math.max(
            document.processedPages,
            completedPages,
          );
          document.progressPercentage =
            POLICY_QUEUE.INSPECTION_PROGRESS_MAX +
            Math.floor(
              ((POLICY_EXTRACTION.PROGRESS_END -
                POLICY_QUEUE.INSPECTION_PROGRESS_MAX) *
                document.processedPages) /
                document.pageCount,
            );
          if (document.processedPages === document.pageCount) {
            document.currentStep = PolicyProcessingStep.ASSEMBLY;
            document.processStatus = PolicyProcessingStatus.PENDING;
          }
        }
      }
      const saved = await repository.save({
        manager,
        entity: PolicyDocument,
        data: document,
      });
      return saved;
    });

  const dispatch = async (id: string) => {
    const document = await change(id, undefined, false);
    if (!document?.pageCount || !document.processingStartedAt) return [];
    const artifacts = {
      bucket,
      region,
      sourceKey: document.storageKey,
      sourceSha256: document.sha256,
    };
    const manifest = await readPolicyInspectionManifest(artifacts);
    if (
      manifest.documentId !== id ||
      manifest.sourceSha256 !== document.sha256 ||
      manifest.schemaVersion !== POLICY_EXTRACTION.MANIFEST_VERSION ||
      manifest.pageCount !== document.pageCount ||
      !validatePolicyRanges(manifest)
    )
      throw new Error(POLICY_PROCESSING_ERRORS.PROCESSING_FAILED);
    const completed = await listCompletedPolicyRanges(artifacts);
    let completedPages = 0;
    const jobs: PolicyRangeJob[] = [];
    const generation = document.processingStartedAt.getTime();
    manifest.ranges.forEach((range, rangeIndex) => {
      if (completed.has(rangeIndex))
        completedPages += range.lastPage - range.firstPage + 1;
      else jobs.push({ documentId: id, rangeIndex, generation });
    });
    await change(id, generation, false, completedPages);
    return jobs;
  };

  const processRange = async (job: PolicyRangeJob, finalAttempt: boolean) => {
    try {
      const document = await lockedDocument(job.documentId);
      if (
        !document?.pageCount ||
        document.currentStep !== PolicyProcessingStep.EXTRACTION ||
        document.processStatus !== PolicyProcessingStatus.PROCESSING ||
        document.processingStartedAt?.getTime() !== job.generation
      )
        return;
      const firstPage = job.rangeIndex * POLICY_CLASSIFICATION.RANGE_PAGES + 1;
      if (
        !Number.isInteger(job.rangeIndex) ||
        job.rangeIndex < 0 ||
        firstPage > document.pageCount
      )
        throw new Error(POLICY_PROCESSING_ERRORS.PROCESSING_FAILED);
      const range = {
        firstPage,
        lastPage: Math.min(
          document.pageCount,
          firstPage + POLICY_CLASSIFICATION.RANGE_PAGES - 1,
        ),
      };
      const content = await readPolicySource(document, bucket, region);
      const pages = await extractPolicyRange({
        content,
        pageCount: document.pageCount,
        range,
        rangeIndex: job.rangeIndex,
      });
      await savePolicyRange(
        {
          bucket,
          region,
          sourceKey: document.storageKey,
          sourceSha256: document.sha256,
        },
        {
          schemaVersion: POLICY_EXTRACTION.RESULT_VERSION,
          documentId: document.id,
          sourceSha256: document.sha256,
          rangeIndex: job.rangeIndex,
          coreRange: range,
          pages,
        },
      );
    } catch (error) {
      if (finalAttempt) await change(job.documentId, job.generation, true);
      throw new Error(POLICY_PROCESSING_ERRORS.PROCESSING_FAILED, {
        cause: error,
      });
    }
  };

  return { findExtractable, dispatch, processRange };
};
