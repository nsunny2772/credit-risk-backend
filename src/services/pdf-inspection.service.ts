import { extname } from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";

import {
  POLICY_PROCESSING_ERRORS,
  POLICY_QUEUE,
} from "@constants/policy-queue.constants";
import { POLICY_EXTRACTION } from "@constants/policy-extraction.constants";
import type {
  ExtractPolicyRangeInput,
  PolicyExtractedPage,
} from "@src/types/policy-extraction.types";
import type { PolicyPageClassification } from "@src/types/policy-classification.types";
import type {
  ClassifiedPdfInspectionResult,
  PdfInspectionInput,
  PdfInspectionMessage,
  PdfInspectionResult,
  PdfWorkerInput,
} from "@src/types/policy-queue.types";

export class InvalidPolicyPdfError extends Error {}

const createPdfWorker = ({ workerFile, data }: PdfWorkerInput) => {
  const extension = extname(fileURLToPath(import.meta.url));
  const worker = new Worker(
    new URL("../workers/" + workerFile + extension, import.meta.url),
    {
      workerData: data,
      execArgv: extension === ".ts" ? ["--import", "tsx"] : [],
    },
  );
  return worker;
};

export const inspectPolicyPdf = ({ content, onProgress }: PdfInspectionInput) =>
  new Promise<ClassifiedPdfInspectionResult>((resolve, reject) => {
    const worker = createPdfWorker({
      workerFile: "pdf-inspection.worker",
      data: { content },
    });
    let result: PdfInspectionResult | undefined;
    const pages: PolicyPageClassification[] = [];
    let failure: Error | undefined;
    let updates = Promise.resolve();
    const timeout = setTimeout(() => {
      failure = new Error(POLICY_PROCESSING_ERRORS.INSPECTION_TIMEOUT);
      void worker.terminate();
    }, POLICY_QUEUE.INSPECTION_TIMEOUT_MS);
    worker.on("message", (message: PdfInspectionMessage) => {
      if (message.type === "progress") {
        updates = updates
          .then(async () => {
            if (!failure) await onProgress(message);
          })
          .catch((error: unknown) => {
            failure =
              error instanceof Error
                ? error
                : new Error(POLICY_PROCESSING_ERRORS.PROCESSING_FAILED);
            void worker.terminate();
          });
      } else if (message.type === "pages") {
        for (const page of message.pages) pages.push(page);
      } else if (message.type === "complete") result = message;
      else {
        failure = new InvalidPolicyPdfError(
          POLICY_PROCESSING_ERRORS[message.reason],
        );
      }
    });
    worker.on("error", () => {
      failure ??= new Error(POLICY_PROCESSING_ERRORS.PROCESSING_FAILED);
    });
    worker.on("exit", (code) => {
      clearTimeout(timeout);
      void updates.then(() => {
        if (failure) reject(failure);
        else if (code !== 0 || !result)
          reject(new Error(POLICY_PROCESSING_ERRORS.PROCESSING_FAILED));
        else if (
          pages.length !== result.pageCount ||
          pages.some((page, index) => page.page !== index + 1)
        )
          reject(new Error(POLICY_PROCESSING_ERRORS.PROCESSING_FAILED));
        else resolve({ ...result, pages });
      });
    });
  });

export const extractPolicyRange = (input: ExtractPolicyRangeInput) =>
  new Promise<PolicyExtractedPage[]>((resolve, reject) => {
    const worker = createPdfWorker({
      workerFile: "pdf-range.worker",
      data: input,
    });
    let pages: PolicyExtractedPage[] | undefined;
    const timeout = setTimeout(() => {
      pages = undefined;
      void worker.terminate();
    }, POLICY_EXTRACTION.TIMEOUT_MS);
    worker.on("message", (message: { pages?: PolicyExtractedPage[] }) => {
      pages = message.pages;
    });
    worker.on("error", () => {
      pages = undefined;
    });
    worker.on("exit", (code) => {
      clearTimeout(timeout);
      if (code !== 0 || !pages)
        reject(new Error(POLICY_PROCESSING_ERRORS.PROCESSING_FAILED));
      else resolve(pages);
    });
  });
