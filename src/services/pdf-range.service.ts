import { extname } from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";

import { POLICY_EXTRACTION } from "@constants/policy-extraction.constants";
import { POLICY_PROCESSING_ERRORS } from "@constants/policy-queue.constants";
import type {
  ExtractPolicyRangeInput,
  PolicyExtractedPage,
} from "@src/types/policy-extraction.types";

export const extractPolicyRange = (input: ExtractPolicyRangeInput) =>
  new Promise<PolicyExtractedPage[]>((resolve, reject) => {
    const extension = extname(fileURLToPath(import.meta.url));
    const worker = new Worker(
      new URL("../workers/pdf-range.worker" + extension, import.meta.url),
      {
        workerData: input,
        execArgv: extension === ".ts" ? ["--import", "tsx"] : [],
      },
    );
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
