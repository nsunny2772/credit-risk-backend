import { parentPort, workerData } from "node:worker_threads";

import * as mupdf from "mupdf";

import { POLICY_EXTRACTION } from "@constants/policy-extraction.constants";
import type { PdfStructuredPage } from "@src/types/policy-classification.types";
import type {
  ExtractPolicyRangeInput,
  PolicyExtractedPage,
} from "@src/types/policy-extraction.types";

const extract = () => {
  const { content, pageCount, range } = workerData as ExtractPolicyRangeInput;
  const document = mupdf.Document.openDocument(
    new Uint8Array(content),
    "application/pdf",
  );
  try {
    if (
      !document.isPDF() ||
      document.needsPassword() ||
      document.countPages() !== pageCount
    )
      throw new Error("Invalid PDF");
    const pages: PolicyExtractedPage[] = [];
    const first = Math.max(
      1,
      range.firstPage - POLICY_EXTRACTION.CONTEXT_PAGES,
    );
    const last = Math.min(
      pageCount,
      range.lastPage + POLICY_EXTRACTION.CONTEXT_PAGES,
    );
    let bytes = 0;
    for (let number = first; number <= last; number++) {
      const page = document.loadPage(number - 1);
      try {
        const structured = page.toStructuredText("preserve-spans");
        try {
          const text = structured.asText();
          const blocks = (
            JSON.parse(structured.asJSON()) as PdfStructuredPage
          ).blocks.filter((block) => block.type === "text");
          const result = {
            page: number,
            core: number >= range.firstPage && number <= range.lastPage,
            text,
            blocks,
          };
          bytes += Buffer.byteLength(JSON.stringify(result));
          if (bytes > POLICY_EXTRACTION.MAX_RESULT_BYTES)
            throw new Error("Range too large");
          pages.push(result);
        } finally {
          structured.destroy();
        }
      } finally {
        page.destroy();
      }
    }
    parentPort?.postMessage({ pages });
  } finally {
    document.destroy();
  }
};

try {
  extract();
} catch {
  parentPort?.postMessage({ failed: true });
}
