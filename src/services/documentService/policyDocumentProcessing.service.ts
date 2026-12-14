import { createHash } from "node:crypto";

import type { GetDocumentAnalysisCommandOutput } from "@aws-sdk/client-textract";
import { v4 as uuid } from "uuid";

import {
  EXTRACTION_ERRORS,
  EXTRACTION_PIPELINE_VERSION,
  MAX_EXTRACTION_BYTES,
  MAX_NORMALIZED_BYTES,
  TextractStatus,
  TEXTRACT_FEATURES,
} from "@constants/extraction.constants";
import { JobErrorCategory, ProcessingStatus } from "@constants/job.constants";
import {
  normalizedDocumentSchema,
  rawPartSchema,
  extractionQualitySchema,
} from "@models/extraction.model";
import type {
  RunExtractionInput,
  SaveArtifactInput,
} from "@src/types/extraction.types";
import type {
  PolicyProcessingDependencies,
  ProcessPolicyInput,
} from "@src/types/job.types";
import {
  normalizeTextract,
  validateExtraction,
  readExtractionArtifact,
} from "@utils/policyExtraction.utils";
import { AppError } from "@utils/app-error";
import { ProcessingDeferredError } from "@utils/processing-deferred-error";
import { buildExtractionArtifactKey } from "@utils/storage-key";
import { throwError } from "@utils/throw-error";
import { verifyDocumentObject } from "@utils/verify-document-object";

const { ANALYSIS_LIMIT, AWS_PERMANENT, AWS_RETRYABLE, EXTRACTION_INTEGRITY } =
  EXTRACTION_ERRORS;
const digest = (bytes: Buffer | string) =>
  createHash("sha256").update(bytes).digest("hex");
const createPolicyDocumentProcessingService = ({
  repository,
  config,
  textract,
  extractions,
  storage,
  logger,
}: PolicyProcessingDependencies) => {
  const profile = digest(
    JSON.stringify({
      features: TEXTRACT_FEATURES,
      text: config.textractMinTextConfidence,
      critical: config.textractMinCriticalValueConfidence,
      table: config.textractMinTableConfidence,
    }),
  ).slice(0, 16);
  const pipelineVersion = `${EXTRACTION_PIPELINE_VERSION}-${profile}`;
  const saveArtifact = async ({
    attempt,
    body,
    artifact,
  }: SaveArtifactInput) => {
    const sha256 = digest(body);
    const key = buildExtractionArtifactKey({
      tenantId: attempt.payload.tenantId,
      policyId: attempt.payload.policyId,
      policyVersionId: attempt.payload.policyVersionId,
      pipelineVersion,
      sha256,
      artifact,
    });
    await storage.writeObject({
      key,
      body,
      sha256,
      byteSize: body.length,
      contentType: "application/json",
      metadata: {
        sha256,
        documentid: attempt.payload.documentId,
        organizationid: attempt.payload.tenantId,
      },
    });
    return { key, sha256, bytes: body.length };
  };
  const run = async (input: Omit<RunExtractionInput, "pipelineVersion">) => {
    const { payload, token, document } = input;
    const attempt = { payload, token, pipelineVersion };
    const clientRequestToken = digest(
      `${payload.tenantId}:${document.id}:${document.sha256}:${pipelineVersion}`,
    );
    let record = await extractions.ensure({
      ...attempt,
      document,
      clientRequestToken,
    });
    if (record.textractStatus === TextractStatus.FAILED) {
      const { code, message } = AWS_PERMANENT;
      throwError(422, code, message);
    }
    const elapsed = Date.now() - record.requestedAt.getTime();
    const limit = () => {
      const { code, message } = ANALYSIS_LIMIT;
      throwError(422, code, message);
    };
    if (
      !record.completedAt &&
      elapsed > config.textractMaxAnalysisAgeSeconds * 1000
    )
      limit();
    if (!record.textractJobId) {
      const textractJobId = await textract.start({
        bucket: config.s3Bucket,
        key: document.objectKey,
        clientRequestToken: record.clientRequestToken,
      });
      await extractions.recordStarted({ ...attempt, textractJobId });
      record = { ...record, textractJobId };
      logger.info("policy_extraction", {
        documentId: document.id,
        tenantId: payload.tenantId,
        operation: "analysis_started",
        pipelineVersion,
      });
    }
    await extractions.stage({
      ...attempt,
      status: ProcessingStatus.TEXTRACT_PROCESSING,
    });
    if (!record.completedAt) {
      if (
        record.rawParts.length >= config.textractMaxResultPages ||
        record.getCalls >= config.textractMaxGetCalls
      )
        limit();
      const calls = await extractions.reserveGet(attempt);
      if (calls > config.textractMaxGetCalls) limit();
      const jobId = record.textractJobId;
      if (!jobId) {
        const { code, message } = EXTRACTION_INTEGRITY;
        throwError(503, code, message);
      }
      const response = await textract.get({
        jobId,
        nextToken: record.nextToken ?? undefined,
      });
      const status = response.JobStatus;
      if (status === TextractStatus.IN_PROGRESS) {
        await extractions.capture({
          ...attempt,
          expectedNextToken: record.nextToken,
          nextToken: record.nextToken,
          textractStatus: status,
        });
        throw new ProcessingDeferredError(
          Math.min(
            60000,
            config.textractPollDelayMs *
              Math.max(1, Math.min(8, Math.ceil(calls / 6))),
          ),
        );
      }
      if (
        status !== TextractStatus.FAILED &&
        status !== TextractStatus.SUCCEEDED &&
        status !== TextractStatus.PARTIAL_SUCCESS
      ) {
        const { code, message } = AWS_RETRYABLE;
        throwError(503, code, message);
      }
      const pageCount = response.DocumentMetadata?.Pages;
      if (
        (pageCount ?? 0) > config.textractMaxDocumentPages ||
        (response.Blocks ?? []).some(
          (block) => (block.Page ?? 0) > config.textractMaxDocumentPages,
        )
      )
        limit();
      const nextToken = response.NextToken ?? null;
      if (nextToken && nextToken === record.nextToken) limit();
      const { $metadata: metadata, ...rawResponse } = response;
      void metadata;
      const body = Buffer.from(
        JSON.stringify({
          textractJobId: record.textractJobId,
          requestedNextToken: record.nextToken,
          response: rawResponse,
        }),
      );
      if (body.length + record.rawBytes > MAX_EXTRACTION_BYTES) limit();
      const part = await saveArtifact({ attempt, body, artifact: "raw" });
      await extractions.capture({
        ...attempt,
        expectedNextToken: record.nextToken,
        nextToken,
        textractStatus: status,
        pageCount,
        part,
      });
      if (status === TextractStatus.FAILED) {
        const { code, message } = AWS_PERMANENT;
        throwError(422, code, message);
      }
      if (nextToken) throw new ProcessingDeferredError(100);
      record = {
        ...record,
        rawParts: [...record.rawParts, part],
        completedAt: new Date(),
        pageCount: pageCount ?? record.pageCount,
      };
    }
    const responses: GetDocumentAnalysisCommandOutput[] = [];
    let expectedNextToken: string | null = null;
    for (const part of record.rawParts) {
      rawPartSchema.parse(part);
      const bytes = await readExtractionArtifact({
        storage,
        part,
        maxBytes: MAX_EXTRACTION_BYTES,
      });
      const envelope = JSON.parse(bytes.toString("utf8"));
      if (
        envelope.textractJobId !== record.textractJobId ||
        envelope.requestedNextToken !== expectedNextToken ||
        !Array.isArray(envelope.response?.Blocks)
      ) {
        const { code, message } = EXTRACTION_INTEGRITY;
        throwError(503, code, message);
      }
      responses.push(envelope.response);
      expectedNextToken = envelope.response.NextToken ?? null;
    }
    if (!responses.length || expectedNextToken) {
      const { code, message } = EXTRACTION_INTEGRITY;
      throwError(503, code, message);
    }
    await extractions.stage({
      ...attempt,
      status: ProcessingStatus.NORMALIZING,
    });
    const normalized = normalizeTextract({
      documentId: document.id,
      sourceSha256: document.sha256,
      pipelineVersion,
      responses,
    });
    normalizedDocumentSchema.parse(normalized.document);
    await extractions.stage({
      ...attempt,
      status: ProcessingStatus.VALIDATING,
    });
    const quality = validateExtraction({
      ...normalized,
      responses,
      config,
      durationMs: Date.now() - record.requestedAt.getTime(),
    });
    extractionQualitySchema.parse(quality);
    const body = Buffer.from(JSON.stringify(normalized.document));
    if (body.length > MAX_NORMALIZED_BYTES) limit();
    const artifact = await saveArtifact({
      attempt,
      body,
      artifact: "normalized",
    });
    await extractions.complete({
      ...attempt,
      normalized: artifact,
      quality,
      parserVersion: normalized.document.parserVersion,
    });
    logger.info("policy_extraction", {
      tenantId: payload.tenantId,
      documentId: document.id,
      operation: "complete",
      status: quality.status,
      pipelineVersion,
      ...quality.metrics,
    });
    return { status: quality.status };
  };
  const processDocument = async ({
    payload,
    attempt,
    maxAttempts,
  }: ProcessPolicyInput) => {
    const token = uuid();
    try {
      const document = await repository.begin({ payload, token, attempt });
      if (!document) return { alreadyProcessed: true, status: null };
      await verifyDocumentObject({ document, storage });
      const result = await run({
        payload,
        token,
        document,
        startedAt: Date.now(),
      });
      return { alreadyProcessed: false, status: result.status };
    } catch (error) {
      if (error instanceof ProcessingDeferredError) throw error;
      if (
        error instanceof AppError &&
        error.code === "PROCESSING_ATTEMPT_EXPIRED"
      )
        throw error;
      const permanent = error instanceof AppError && error.status < 500;
      const category =
        error instanceof AppError && error.code === "TEXTRACT_PERMANENT"
          ? JobErrorCategory.TEXTRACT_PERMANENT
          : error instanceof AppError && error.code === "TEXTRACT_UNAVAILABLE"
            ? JobErrorCategory.TEXTRACT_UNAVAILABLE
            : error instanceof AppError &&
                error.code === "EXTRACTION_STORAGE_UNAVAILABLE"
              ? JobErrorCategory.EXTRACTION_STORAGE_UNAVAILABLE
              : permanent
                ? JobErrorCategory.INVALID_DOCUMENT
                : error instanceof AppError
                  ? JobErrorCategory.STORAGE_UNAVAILABLE
                  : JobErrorCategory.INFRASTRUCTURE_UNAVAILABLE;
      await repository.finish({
        payload,
        token,
        status:
          permanent || attempt >= maxAttempts
            ? ProcessingStatus.FAILED
            : ProcessingStatus.QUEUED,
        errorCategory: category,
      });
      throw error;
    }
  };
  return { processDocument };
};
export default createPolicyDocumentProcessingService;
