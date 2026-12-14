import { createHash } from "node:crypto";

import type { GetDocumentAnalysisCommandOutput } from "@aws-sdk/client-textract";
import { UnrecoverableError } from "bullmq";

import {
  BORROWER_EXTRACTION_ERRORS,
  BorrowerExtractionStatus,
} from "@constants/borrower-extraction.constants";
import { borrowerExtractionJobSchema } from "@src/jobs/borrowerExtraction.job";
import { rawPartSchema } from "@models/extraction.model";
import type {
  BorrowerProcessingDependencies,
  BorrowerExtractionJob,
} from "@src/types/borrower-extraction.types";
import type { RawPart } from "@src/types/extraction.types";
import { normalizeTextract } from "@utils/policyExtraction.utils";
import { ProcessingDeferredError } from "@utils/processing-deferred-error";
import { AppError } from "@utils/app-error";
import { throwError } from "@utils/throw-error";

const digest = (body: Buffer | string) =>
  createHash("sha256").update(body).digest("hex");
const createBorrowerDocumentProcessingService = ({
  repository,
  config,
  storage,
  textract,
}: BorrowerProcessingDependencies) => {
  const process = async (input: BorrowerExtractionJob) => {
    const payload = borrowerExtractionJobSchema.parse(input);
    const { record, document } = await repository.load(payload);
    if (record.status === BorrowerExtractionStatus.REVIEW_REQUIRED)
      return { status: record.status };
    const token = record.attemptToken;
    if (!token) throw new UnrecoverableError("STALE_BORROWER_ATTEMPT");
    const update = async (
      changes: Parameters<typeof repository.update>[0]["changes"],
    ) => {
      await repository.update({ payload, token, changes });
    };
    const save = async (body: Buffer): Promise<RawPart> => {
      const sha256 = digest(body);
      const key = `tenants/${payload.tenantId}/applications/${document.applicationId}/documents/${document.id}/extractions/${record.id}/${sha256}.json`;
      await storage.writeObject({
        key,
        body,
        byteSize: body.length,
        contentType: "application/json",
        sha256,
        metadata: {
          organizationid: payload.tenantId,
          documentid: document.id,
          sha256,
        },
      });
      return { key, sha256, bytes: body.length };
    };
    try {
      if (
        document.storageNamespace !== storage.namespace ||
        !document.applicationId
      ) {
        const { code, message } = BORROWER_EXTRACTION_ERRORS.INTEGRITY;
        throwError(422, code, message);
      }
      if (
        Date.now() - record.createdAt.getTime() >
          config.textractMaxAnalysisAgeSeconds * 1000 &&
        !record.captured
      ) {
        const { code, message } = BORROWER_EXTRACTION_ERRORS.LIMIT;
        throwError(422, code, message);
      }
      if (!record.textractJobId) {
        const metadata = await storage.getObjectMetadata(document.objectKey);
        if (
          !metadata ||
          metadata.byteSize !== document.byteSize ||
          metadata.metadata.sha256 !== document.sha256
        ) {
          const { code, message } = BORROWER_EXTRACTION_ERRORS.INTEGRITY;
          throwError(422, code, message);
        }
        const textractJobId = await textract.start({
          bucket: config.s3Bucket,
          key: document.objectKey,
          clientRequestToken: digest(
            `${record.id}:${record.sourceSha256}:${record.pipelineVersion}`,
          ),
        });
        await update({ textractJobId });
        record.textractJobId = textractJobId;
      }
      if (!record.captured) {
        if (
          record.getCalls >= config.textractMaxGetCalls ||
          record.rawParts.length >= config.textractMaxResultPages
        ) {
          const { code, message } = BORROWER_EXTRACTION_ERRORS.LIMIT;
          throwError(422, code, message);
        }
        await update({ getCalls: record.getCalls + 1 });
        const response = await textract.get({
          jobId: record.textractJobId,
          nextToken: record.nextToken ?? undefined,
        });
        if (response.JobStatus === "IN_PROGRESS")
          throw new ProcessingDeferredError(config.textractPollDelayMs);
        if (response.JobStatus !== "SUCCEEDED") {
          const { code, message } = BORROWER_EXTRACTION_ERRORS.INTEGRITY;
          throwError(422, code, message);
        }
        if (
          (response.DocumentMetadata?.Pages ?? 0) >
          config.textractMaxDocumentPages
        ) {
          const { code, message } = BORROWER_EXTRACTION_ERRORS.LIMIT;
          throwError(422, code, message);
        }
        const bytes = Buffer.from(
          JSON.stringify({ ...response, $metadata: undefined }),
        );
        if (
          bytes.length > 10000000 ||
          record.rawParts.reduce((sum, part) => sum + part.bytes, 0) +
            bytes.length >
            50000000
        ) {
          const { code, message } = BORROWER_EXTRACTION_ERRORS.LIMIT;
          throwError(422, code, message);
        }
        const part = await save(bytes);
        record.rawParts = [...record.rawParts, part];
        record.captured = !response.NextToken;
        await update({
          rawParts: record.rawParts,
          nextToken: response.NextToken ?? null,
          captured: record.captured,
        });
        if (!record.captured)
          throw new ProcessingDeferredError(config.textractPollDelayMs);
      }
      const responses: GetDocumentAnalysisCommandOutput[] = [];
      for (const value of record.rawParts) {
        const part = rawPartSchema.parse(value);
        const bytes = await storage.readObject({
          key: part.key,
          maxBytes: 10000000,
        });
        if (bytes.length !== part.bytes || digest(bytes) !== part.sha256) {
          const { code, message } = BORROWER_EXTRACTION_ERRORS.INTEGRITY;
          throwError(422, code, message);
        }
        responses.push(JSON.parse(bytes.toString("utf8")));
      }
      const normalized = normalizeTextract({
        documentId: document.id,
        sourceSha256: document.sha256,
        pipelineVersion: record.pipelineVersion,
        responses,
      });
      const body = Buffer.from(
        JSON.stringify({
          ...normalized,
          documentType: "bank_statement",
          verificationStatus: "unverified",
          financialValues: [],
          limitation:
            "Layout and table evidence only; financial mapping requires analyst verification",
        }),
      );
      if (body.length > 10000000) {
        const { code, message } = BORROWER_EXTRACTION_ERRORS.LIMIT;
        throwError(422, code, message);
      }
      const artifact = await save(body);
      await update({
        normalized: artifact,
        status: BorrowerExtractionStatus.REVIEW_REQUIRED,
        errorCode: null,
      });
      return { status: BorrowerExtractionStatus.REVIEW_REQUIRED };
    } catch (error) {
      if (error instanceof ProcessingDeferredError) throw error;
      if (error instanceof AppError && error.status === 409)
        throw new UnrecoverableError("STALE_BORROWER_ATTEMPT");
      await update({
        status: BorrowerExtractionStatus.FAILED,
        errorCode: "BORROWER_EXTRACTION_FAILED",
      });
      if (error instanceof AppError && error.status < 500)
        throw new UnrecoverableError(error.code);
      throw new Error("BORROWER_EXTRACTION_UNAVAILABLE", { cause: error });
    }
  };
  return { process };
};
export default createBorrowerDocumentProcessingService;
