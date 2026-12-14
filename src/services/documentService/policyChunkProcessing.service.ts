import { v4 as uuid } from "uuid";
import { UnrecoverableError } from "bullmq";

import { ChunkRunStatus, CHUNK_ERRORS } from "@constants/chunking.constants";
import { MAX_NORMALIZED_BYTES } from "@constants/extraction.constants";
import { normalizedDocumentSchema } from "@models/extraction.model";
import {
  policyChunkJobId,
  policyChunkJobSchema,
} from "@src/jobs/policyChunk.job";
import createPolicyChunker from "@services/documentService/policyChunking.service";
import type {
  ChunkServiceDependencies,
  ChunkProcessInput,
} from "@src/types/chunking.types";
import { createTokenCounter } from "@utils/token-counter";
import { readExtractionArtifact } from "@utils/policyExtraction.utils";
import { AppError } from "@utils/app-error";
import { throwError } from "@utils/throw-error";

const { INELIGIBLE, INVALID, STALE, UNAVAILABLE } = CHUNK_ERRORS;
const createPolicyChunkProcessingService = ({
  config,
  repository,
  storage,
  logger,
  chunker: suppliedChunker,
}: ChunkServiceDependencies) => {
  const tokens = createTokenCounter();
  const chunker =
    suppliedChunker ??
    createPolicyChunker({
      tokens,
      settings: {
        target: config.chunkTargetTokens,
        maximum: config.chunkMaxTokens,
        overlap: config.chunkOverlapTokens,
      },
    });
  const process = async ({
    payload: input,
    jobId,
    attempt,
    maxAttempts,
  }: ChunkProcessInput) => {
    const parsed = policyChunkJobSchema.safeParse(input);
    if (!parsed.success || policyChunkJobId(parsed.data) !== jobId)
      throw new UnrecoverableError(INELIGIBLE.code);
    const payload = parsed.data;
    const token = uuid();
    const startedAt = Date.now();
    try {
      if (payload.chunkingVersion !== chunker.version) {
        const { code, message } = INELIGIBLE;
        throwError(422, code, message);
      }
      const source = await repository.begin({ payload, token, attempt });
      if (!source)
        return { status: ChunkRunStatus.CHUNKED, alreadyProcessed: true };
      const { extraction, run } = source;
      if (
        extraction.storageNamespace !== storage.namespace ||
        !extraction.normalizedKey ||
        !extraction.normalizedSha256 ||
        !extraction.normalizedBytes
      ) {
        const { code, message } = INELIGIBLE;
        throwError(422, code, message);
      }
      const bytes = await readExtractionArtifact({
        storage,
        part: {
          key: extraction.normalizedKey,
          sha256: extraction.normalizedSha256,
          bytes: extraction.normalizedBytes,
        },
        maxBytes: MAX_NORMALIZED_BYTES,
      });
      let input: unknown;
      try {
        input = JSON.parse(bytes.toString("utf8"));
      } catch {
        const { code, message } = INVALID;
        throwError(422, code, message);
      }
      const normalized = normalizedDocumentSchema.safeParse(input);
      if (!normalized.success) {
        const { code, message } = INVALID;
        throwError(422, code, message);
      }
      const document = normalized.data;
      if (
        document.documentId !== run.documentId ||
        document.sourceSha256 !== extraction.sourceSha256 ||
        document.pipelineVersion !== run.pipelineVersion
      ) {
        const { code, message } = INVALID;
        throwError(422, code, message);
      }
      const chunks = await chunker.chunk(document);
      const metrics = await repository.complete({
        payload,
        token,
        attempt,
        chunks,
        durationMs: Date.now() - startedAt,
        tokenizerVersion: tokens.version,
        pageCount: document.pages.length,
      });
      logger.info("policy_chunking", {
        tenantId: payload.tenantId,
        documentId: payload.documentId,
        policyVersionId: payload.policyVersionId,
        extractionId: payload.extractionId,
        runId: payload.runId,
        chunkingVersion: chunker.version,
        ...metrics,
      });
      return { status: ChunkRunStatus.CHUNKED, alreadyProcessed: false };
    } catch (error) {
      if (error instanceof AppError && error.code === STALE.code)
        throw new UnrecoverableError(STALE.code);
      const permanent = error instanceof AppError && error.status < 500;
      await repository.fail({
        payload,
        token,
        attempt,
        terminal: permanent || attempt >= maxAttempts,
        code: permanent ? error.code : UNAVAILABLE.code,
      });
      if (permanent) throw new UnrecoverableError(error.code);
      throw new Error(UNAVAILABLE.code, { cause: error });
    }
  };
  return { process, version: chunker.version };
};
export default createPolicyChunkProcessingService;
