import { parentPort, workerData } from "node:worker_threads";

import * as mupdf from "mupdf";

import { POLICY_QUEUE } from "@constants/policy-queue.constants";
import type { PdfInspectionMessage } from "@src/types/policy-queue.types";

const send = (message: PdfInspectionMessage) =>
  parentPort?.postMessage(message);

const inspect = () => {
  let document: mupdf.Document | undefined;
  try {
    document = mupdf.Document.openDocument(
      new Uint8Array(workerData.content),
      "application/pdf",
    );
    if (!document.isPDF()) {
      send({ type: "failed", reason: "INVALID_PDF" });
      return;
    }
    if (document.needsPassword()) {
      send({ type: "failed", reason: "PASSWORD_PROTECTED" });
      return;
    }
    const pageCount = document.countPages();
    if (pageCount < 1) {
      send({ type: "failed", reason: "EMPTY_PDF" });
      return;
    }
    let pagesWithText = 0;
    let lastUpdate = 0;
    send({ type: "progress", pageCount, processedPages: 0 });
    for (let index = 0; index < pageCount; index++) {
      const page = document.loadPage(index);
      try {
        const text = page.toStructuredText("");
        try {
          if (text.asText().trim()) pagesWithText++;
        } finally {
          text.destroy();
        }
      } finally {
        page.destroy();
      }
      if (
        Date.now() - lastUpdate >= POLICY_QUEUE.PROGRESS_INTERVAL_MS ||
        index + 1 === pageCount
      ) {
        send({ type: "progress", pageCount, processedPages: index + 1 });
        lastUpdate = Date.now();
      }
    }
    send({ type: "complete", pageCount, pagesWithText });
  } catch {
    send({ type: "failed", reason: "INVALID_PDF" });
  } finally {
    document?.destroy();
  }
};

inspect();
