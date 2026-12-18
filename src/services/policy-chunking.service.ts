import { RecursiveCharacterTextSplitter } from "@langchain/textsplitters";
import { In } from "typeorm";

import {
  POLICY_CHUNKING,
  POLICY_CHUNKING_ERRORS,
} from "@constants/policy-chunking.constants";
import {
  PolicyProcessingStatus,
  PolicyProcessingStep,
} from "@constants/policy-processing.constants";
import { POLICY_PROCESSING_ERRORS } from "@constants/policy-queue.constants";
import { PolicyDocument } from "@models/policy-document.model";
import {
  readPolicyChunkSource,
  saveAssembledPolicy,
  savePolicyChunkingReport,
} from "@services/policy-artifacts.service";
import type {
  PolicyChunk,
  PolicyChunkSpan,
  PolicyChunkStreamInput,
  PolicyChunkingDependencies,
} from "@src/types/policy-chunking.types";
import type { PolicyAssemblyJob } from "@src/types/policy-assembly.types";
import { InvalidPolicyChunkingError } from "@utils/policy-chunking-error";

const splitter = new RecursiveCharacterTextSplitter({
  chunkSize: POLICY_CHUNKING.CHUNK_SIZE,
  chunkOverlap: POLICY_CHUNKING.CHUNK_OVERLAP,
  separators: ["\n\n", "\n", ". ", " ", ""],
  keepSeparator: true,
});

const isHeading = (text: string) =>
  text.length <= 160 &&
  /^(?:(?:section|chapter|article|appendix)\s+[\w.]+[\s:.-]|[A-Z]?\d+(?:\.\d+)+[.)]?\s+\S)/i.test(
    text,
  );

const normalize = (text: string) => text.replace(/\s+/g, " ").trim();

const createChunkStream = async function* ({
  source,
  counts,
  documentId,
  sourceSha256,
  pageCount,
}: PolicyChunkStreamInput) {
  let buffer = "";
  let spans: PolicyChunkSpan[] = [];
  let section: string | null = null;
  let lastEmittedEnd = 0;
  let lastEmittedStart = -1;
  let checkedReport = false;
  async function* flush(final: boolean) {
    if (!buffer.trim()) return;
    const chunks = await splitter.splitText(buffer);
    let previousStart = -1;
    let previousEnd = 0;
    let retain = 0;
    for (let index = 0; index < chunks.length; index++) {
      const text = chunks[index];
      if (!text) continue;
      const start = buffer.indexOf(text, previousStart + 1);
      if (start < 0 || buffer.slice(previousEnd, start).trim())
        throw new InvalidPolicyChunkingError(
          POLICY_CHUNKING_ERRORS.INVALID_CHUNKS,
        );
      const end = start + text.length;
      previousStart = start;
      previousEnd = end;
      if (!final && index === chunks.length - 1) {
        retain = start;
        break;
      }
      if (start <= lastEmittedStart || end <= lastEmittedEnd) continue;
      const covered = spans.filter(
        (span) => span.start < end && span.end > start,
      );
      const first = covered[0];
      const last = covered[covered.length - 1];
      if (!first || !last)
        throw new InvalidPolicyChunkingError(
          POLICY_CHUNKING_ERRORS.INVALID_CHUNKS,
        );
      const chunk: PolicyChunk = {
        chunkIndex: counts.chunks++,
        documentId,
        sourceSha256,
        pageStart: first.page,
        pageEnd: last.page,
        section,
        text,
      };
      lastEmittedStart = start;
      lastEmittedEnd = end;
      yield Buffer.from(JSON.stringify(chunk) + "\n");
    }
    if (final && buffer.slice(previousEnd).trim())
      throw new InvalidPolicyChunkingError(
        POLICY_CHUNKING_ERRORS.INVALID_CHUNKS,
      );
    if (final) {
      buffer = "";
      spans = [];
      lastEmittedStart = -1;
      lastEmittedEnd = 0;
    } else {
      if (retain <= 0)
        throw new InvalidPolicyChunkingError(
          POLICY_CHUNKING_ERRORS.INVALID_CHUNKS,
        );
      buffer = buffer.slice(retain);
      spans = spans
        .filter((span) => span.end > retain)
        .map((span) => ({
          ...span,
          start: Math.max(0, span.start - retain),
          end: span.end - retain,
        }));
      lastEmittedStart -= retain;
      lastEmittedEnd = Math.max(0, lastEmittedEnd - retain);
    }
  }
  for await (const { page, report } of source) {
    if (!checkedReport) {
      if (report.documentId !== documentId || report.pageCount !== pageCount)
        throw new InvalidPolicyChunkingError(
          POLICY_CHUNKING_ERRORS.INVALID_SOURCE,
        );
      checkedReport = true;
    }
    const blocks = page.blocks
      .map((block) =>
        (block.lines ?? [])
          .map((line) => line.text)
          .join("\n")
          .trim(),
      )
      .filter(Boolean);
    const paragraphs =
      normalize(blocks.join(" ")) === normalize(page.text)
        ? blocks
        : page.text
            .split(/\n\s*\n/)
            .map((part) => part.trim())
            .filter(Boolean);
    for (const paragraph of paragraphs) {
      if (isHeading(paragraph.split("\n")[0] ?? "")) {
        yield* flush(true);
        section = (paragraph.split("\n")[0] ?? "").trim();
      }
      // Bound memory even for a single unusually large PDF text block.
      for (
        let offset = 0;
        offset < paragraph.length;
        offset += POLICY_CHUNKING.WINDOW_SIZE / 2
      ) {
        const part = paragraph.slice(
          offset,
          offset + POLICY_CHUNKING.WINDOW_SIZE / 2,
        );
        const separator = buffer && offset === 0 ? "\n\n" : "";
        const start = buffer.length + separator.length;
        buffer += separator + part;
        spans.push({ start, end: buffer.length, page: page.page });
        if (buffer.length >= POLICY_CHUNKING.WINDOW_SIZE) yield* flush(false);
      }
    }
  }
  yield* flush(true);
  if (!checkedReport || !counts.chunks)
    throw new InvalidPolicyChunkingError(POLICY_CHUNKING_ERRORS.INVALID_CHUNKS);
};

export const createPolicyChunkingService = ({
  repository,
  bucket,
  region,
}: PolicyChunkingDependencies) => {
  const findChunkable = () =>
    repository.transaction((manager) =>
      repository.find({
        manager,
        entity: PolicyDocument,
        options: {
          where: {
            currentStep: PolicyProcessingStep.CHUNKING,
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
        document.currentStep !== PolicyProcessingStep.CHUNKING ||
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
    outcome: "complete" | "failed",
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
        document.currentStep !== PolicyProcessingStep.CHUNKING ||
        document.processStatus !== PolicyProcessingStatus.PROCESSING ||
        document.processingStartedAt?.getTime() !== job.generation
      )
        return;
      if (outcome === "failed") {
        document.processStatus = PolicyProcessingStatus.FAILED;
        document.processingError =
          error ?? POLICY_PROCESSING_ERRORS.PROCESSING_FAILED;
        document.processingCompletedAt = new Date();
      } else {
        document.currentStep = PolicyProcessingStep.EMBEDDING;
        document.processStatus = PolicyProcessingStatus.PENDING;
        document.processedPages = document.pageCount ?? 0;
        document.progressPercentage = POLICY_CHUNKING.PROGRESS_END;
      }
      await repository.save({
        manager,
        entity: PolicyDocument,
        data: document,
      });
    });
  const chunk = async (job: PolicyAssemblyJob, finalAttempt: boolean) => {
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
        document.currentStep !== PolicyProcessingStep.CHUNKING ||
        document.processStatus !== PolicyProcessingStatus.PROCESSING ||
        document.processingStartedAt?.getTime() !== job.generation
      )
        return;
      if (!document.pageCount)
        throw new InvalidPolicyChunkingError(
          POLICY_CHUNKING_ERRORS.INVALID_SOURCE,
        );
      const artifacts = {
        bucket,
        region,
        sourceKey: document.storageKey,
        sourceSha256: document.sha256,
      };
      const key =
        document.storageKey.slice(0, document.storageKey.lastIndexOf("/") + 1) +
        "chunks-v1-" +
        document.sha256 +
        ".jsonl";
      const counts = { chunks: 0 };
      const checksum = await saveAssembledPolicy({
        bucket,
        region,
        key,
        pages: createChunkStream({
          source: readPolicyChunkSource(artifacts),
          counts,
          documentId: document.id,
          sourceSha256: document.sha256,
          pageCount: document.pageCount,
        }),
      });
      await savePolicyChunkingReport(artifacts, {
        schemaVersion: POLICY_CHUNKING.VERSION,
        documentId: document.id,
        sourceSha256: document.sha256,
        pageCount: document.pageCount,
        chunkCount: counts.chunks,
        chunkSize: POLICY_CHUNKING.CHUNK_SIZE,
        chunkOverlap: POLICY_CHUNKING.CHUNK_OVERLAP,
        artifactKey: key,
        artifactSha256: checksum,
      });
      await update(job, "complete");
    } catch (error) {
      if (error instanceof InvalidPolicyChunkingError || finalAttempt)
        await update(
          job,
          "failed",
          error instanceof InvalidPolicyChunkingError
            ? error.message
            : undefined,
        );
      throw error;
    }
  };
  return { findChunkable, prepare, chunk };
};
