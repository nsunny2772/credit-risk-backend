import { In } from "typeorm";

import {
  POLICY_ASSEMBLY,
  POLICY_ASSEMBLY_ERRORS,
} from "@constants/policy-assembly.constants";
import { PolicyPageLabel } from "@constants/policy-classification.constants";
import {
  PolicyProcessingStatus,
  PolicyProcessingStep,
} from "@constants/policy-processing.constants";
import { POLICY_EXTRACTION } from "@constants/policy-extraction.constants";
import {
  POLICY_QUEUE,
  POLICY_PROCESSING_ERRORS,
} from "@constants/policy-queue.constants";
import { PolicyDocument } from "@models/policy-document.model";
import type { DocumentRepository } from "@repositories/document.repository";
import {
  readPolicyInspectionManifest,
  readPolicyRange,
  saveAssembledPolicy,
  savePolicyAssemblyReport,
  validatePolicyRanges,
} from "@services/policy-artifacts.service";
import type { PolicyAssemblyJob } from "@src/types/policy-assembly.types";
import { InvalidPolicyAssemblyError } from "@utils/policy-assembly-error";

export const createPolicyAssemblyService = (
  repository: DocumentRepository,
  bucket: string,
  region: string,
) => {
  const findAssemblable = () =>
    repository.transaction((manager) =>
      repository.find({
        manager,
        entity: PolicyDocument,
        options: {
          where: {
            currentStep: PolicyProcessingStep.ASSEMBLY,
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

  const prepare = (id: string) =>
    repository.transaction(async (manager) => {
      const document = await repository.findOne({
        manager,
        entity: PolicyDocument,
        options: { where: { id }, lock: { mode: "pessimistic_write" } },
      });
      if (
        !document ||
        document.currentStep !== PolicyProcessingStep.ASSEMBLY ||
        ![
          PolicyProcessingStatus.PENDING,
          PolicyProcessingStatus.PROCESSING,
        ].includes(document.processStatus as PolicyProcessingStatus)
      )
        return null;
      if (
        document.processStatus === PolicyProcessingStatus.PENDING ||
        !document.processingStartedAt
      ) {
        document.processStatus = PolicyProcessingStatus.PROCESSING;
        document.processingStartedAt = new Date();
        document.processedPages = 0;
        await repository.save({
          manager,
          entity: PolicyDocument,
          data: document,
        });
      }
      return {
        documentId: id,
        generation: document.processingStartedAt.getTime(),
      };
    });

  const update = (
    job: PolicyAssemblyJob,
    completedPages: number,
    outcome: "progress" | "complete" | "failed",
    error?: string,
  ) =>
    repository.transaction(async (manager) => {
      const document = await repository.findOne({
        manager,
        entity: PolicyDocument,
        options: {
          where: { id: job.documentId },
          lock: { mode: "pessimistic_write" },
        },
      });
      if (
        !document ||
        document.currentStep !== PolicyProcessingStep.ASSEMBLY ||
        document.processStatus !== PolicyProcessingStatus.PROCESSING ||
        document.processingStartedAt?.getTime() !== job.generation
      )
        return;
      document.processedPages = Math.max(
        document.processedPages,
        completedPages,
      );
      if (outcome === "failed") {
        document.processStatus = PolicyProcessingStatus.FAILED;
        document.processingError =
          error ?? POLICY_PROCESSING_ERRORS.PROCESSING_FAILED;
        document.processingCompletedAt = new Date();
      } else if (outcome === "complete") {
        document.currentStep = PolicyProcessingStep.CHUNKING;
        document.processStatus = PolicyProcessingStatus.PENDING;
        document.progressPercentage = POLICY_ASSEMBLY.PROGRESS_END;
      } else if (document.pageCount) {
        document.progressPercentage =
          POLICY_EXTRACTION.PROGRESS_END +
          Math.floor(
            ((POLICY_ASSEMBLY.PROGRESS_END - POLICY_EXTRACTION.PROGRESS_END) *
              document.processedPages) /
              document.pageCount,
          );
      }
      await repository.save({
        manager,
        entity: PolicyDocument,
        data: document,
      });
    });

  const assemble = async (job: PolicyAssemblyJob, finalAttempt: boolean) => {
    try {
      const document = await repository.transaction((manager) =>
        repository.findOne({
          manager,
          entity: PolicyDocument,
          options: { where: { id: job.documentId } },
        }),
      );
      if (
        !document ||
        document.currentStep !== PolicyProcessingStep.ASSEMBLY ||
        document.processStatus !== PolicyProcessingStatus.PROCESSING ||
        document.processingStartedAt?.getTime() !== job.generation
      )
        return;
      if (!document.pageCount)
        throw new InvalidPolicyAssemblyError(
          POLICY_ASSEMBLY_ERRORS.INCOMPLETE_PAGES,
        );
      const artifacts = {
        bucket,
        region,
        sourceKey: document.storageKey,
        sourceSha256: document.sha256,
      };
      const manifest = await readPolicyInspectionManifest(artifacts);
      if (
        manifest.documentId !== document.id ||
        manifest.sourceSha256 !== document.sha256 ||
        manifest.schemaVersion !== POLICY_EXTRACTION.MANIFEST_VERSION ||
        manifest.pageCount !== document.pageCount ||
        !validatePolicyRanges(manifest) ||
        manifest.pages.length !== manifest.pageCount ||
        manifest.pages.some((page, index) => page.page !== index + 1)
      )
        throw new InvalidPolicyAssemblyError(
          POLICY_ASSEMBLY_ERRORS.INCOMPLETE_PAGES,
        );

      const documentId = document.id;
      const sourceSha256 = document.sha256;
      let processed = 0;
      let emptyPages = 0;
      let lastUpdate = 0;
      async function* pages() {
        let boundary = new Map<number, string>();
        for (let index = 0; index < manifest.ranges.length; index++) {
          const range = manifest.ranges[index];
          if (!range)
            throw new InvalidPolicyAssemblyError(
              POLICY_ASSEMBLY_ERRORS.INCOMPLETE_PAGES,
            );
          const result = await readPolicyRange(artifacts, index);
          const first = Math.max(
            1,
            range.firstPage - POLICY_EXTRACTION.CONTEXT_PAGES,
          );
          const last = Math.min(
            manifest.pageCount,
            range.lastPage + POLICY_EXTRACTION.CONTEXT_PAGES,
          );
          if (
            result.schemaVersion !== POLICY_EXTRACTION.RESULT_VERSION ||
            result.documentId !== documentId ||
            result.sourceSha256 !== sourceSha256 ||
            result.rangeIndex !== index ||
            result.coreRange.firstPage !== range.firstPage ||
            result.coreRange.lastPage !== range.lastPage ||
            result.pages.length !== last - first + 1
          )
            throw new InvalidPolicyAssemblyError(
              POLICY_ASSEMBLY_ERRORS.INVALID_RANGE,
            );
          const nextBoundary = new Map<number, string>();
          for (let offset = 0; offset < result.pages.length; offset++) {
            const page = result.pages[offset];
            if (!page)
              throw new InvalidPolicyAssemblyError(
                POLICY_ASSEMBLY_ERRORS.INCOMPLETE_PAGES,
              );
            const number = first + offset;
            const core = number >= range.firstPage && number <= range.lastPage;
            if (page.page !== number || page.core !== core)
              throw new InvalidPolicyAssemblyError(
                POLICY_ASSEMBLY_ERRORS.INCOMPLETE_PAGES,
              );
            const content = JSON.stringify({
              page: number,
              text: page.text,
              blocks: page.blocks,
            });
            const prior = boundary.get(number);
            if (prior !== undefined && prior !== content)
              throw new InvalidPolicyAssemblyError(
                POLICY_ASSEMBLY_ERRORS.BOUNDARY_CONFLICT,
              );
            if (number > range.lastPage - POLICY_EXTRACTION.CONTEXT_PAGES)
              nextBoundary.set(number, content);
            if (!core) continue;
            if (number !== processed + 1)
              throw new InvalidPolicyAssemblyError(
                POLICY_ASSEMBLY_ERRORS.INCOMPLETE_PAGES,
              );
            if (!page.text.trim()) {
              emptyPages++;
              if (
                !manifest.pages[number - 1]?.labels.includes(
                  PolicyPageLabel.BLANK,
                )
              )
                throw new InvalidPolicyAssemblyError(
                  POLICY_ASSEMBLY_ERRORS.NATIVE_TEXT_MISSING,
                );
            }
            processed++;
            yield Buffer.from(content + "\n");
          }
          boundary = nextBoundary;
          if (Date.now() - lastUpdate > POLICY_QUEUE.PROGRESS_INTERVAL_MS) {
            await update(job, processed, "progress");
            lastUpdate = Date.now();
          }
        }
        if (processed !== manifest.pageCount)
          throw new InvalidPolicyAssemblyError(
            POLICY_ASSEMBLY_ERRORS.INCOMPLETE_PAGES,
          );
      }
      const key =
        document.storageKey.slice(0, document.storageKey.lastIndexOf("/") + 1) +
        "assembled-v1-" +
        document.sha256 +
        ".jsonl";
      const checksum = await saveAssembledPolicy({
        bucket,
        region,
        key,
        pages: pages(),
      });
      await savePolicyAssemblyReport(artifacts, {
        schemaVersion: POLICY_ASSEMBLY.VERSION,
        documentId: document.id,
        sourceSha256: document.sha256,
        pageCount: manifest.pageCount,
        rangeCount: manifest.ranges.length,
        artifactKey: key,
        artifactSha256: checksum,
        pagesWithoutNativeText: emptyPages,
      });
      await update(job, processed, "complete");
    } catch (error) {
      if (error instanceof InvalidPolicyAssemblyError || finalAttempt)
        await update(
          job,
          0,
          "failed",
          error instanceof InvalidPolicyAssemblyError
            ? error.message
            : undefined,
        );
      throw error;
    }
  };
  return { findAssemblable, prepare, assemble };
};
