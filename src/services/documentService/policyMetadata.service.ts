import { DOCUMENT_ERRORS } from "@constants/upload-document.constants";
import { MAX_NORMALIZED_BYTES } from "@constants/extraction.constants";
import createMetadataRepository from "@repositories/policyMetadata.repository";
import createMetadataProvider from "@services/documentService/policyMetadataProvider.service";
import createPolicyChunkRepository from "@repositories/policyChunk.repository";
import createPolicyChunker from "@services/documentService/policyChunking.service";
import { createTokenCounter } from "@utils/token-counter";
import { readExtractionArtifact } from "@utils/policyExtraction.utils";
import { normalizedDocumentSchema } from "@models/extraction.model";
import {
  MetadataStatus,
  METADATA_FIELDS,
  POLICY_METADATA_VERSION,
  METADATA_ERRORS,
  REQUIRED_METADATA_FIELDS,
} from "@constants/policy-metadata.constants";
import {
  DocumentProgressStage,
  DocumentStageStatus,
} from "@constants/document-progress.constants";
import type { DocumentProgressService } from "@src/types/document-progress.types";
import type {
  MetadataDependencies,
  MetadataSelection,
  MetadataReviewInput,
  MetadataJob,
  MetadataValues,
} from "@src/types/policy-metadata.types";
import {
  extractPolicyMetadata,
  metadataExcerpts,
  resolveMetadata,
  metadataDate,
} from "@utils/policy-metadata";
import { AppError } from "@utils/app-error";
import { throwError } from "@utils/throw-error";

const { NOT_READY, INVALID, CONFLICT } = METADATA_ERRORS;
const createPolicyMetadataService = ({
  config,
  database,
  storage,
  producer,
  provider = createMetadataProvider({ config }),
  progress: apiProgress,
}: MetadataDependencies) => {
  const repository = createMetadataRepository({ database });
  const chunks = createPolicyChunkRepository({ database });
  const chunker = createPolicyChunker({
    tokens: createTokenCounter(),
    settings: {
      target: config.chunkTargetTokens,
      maximum: config.chunkMaxTokens,
      overlap: config.chunkOverlapTokens,
    },
  });
  const continueChunks = async (input: MetadataSelection) => {
    const source = await repository.source(input);
    if (source.metadata?.status !== MetadataStatus.READY || !source.processing)
      return;
    const payload = await chunks.prepare({
      payload: {
        tenantId: input.organizationId,
        documentId: input.id,
        policyId: source.processing.policyId,
        policyVersionId: source.processing.policyVersionId,
      },
      chunkingVersion: chunker.version,
    });
    if (payload) {
      if (!producer.enqueuePolicyChunks) {
        const { code, message } = NOT_READY;
        throwError(503, code, message);
      }
      await producer.enqueuePolicyChunks(payload);
    }
  };
  const inspect = async (input: MetadataSelection) => {
    const source = await repository.source(input);
    return {
      metadata: source.metadata,
      quality: source.extraction.quality,
      approval: {
        status: source.policy.status,
        independentReviewerRequired: !config.allowSelfPolicyApproval,
        operatorVerified: false,
      },
    };
  };
  const request = async (input: MetadataSelection) => {
    const source = await repository.source(input);
    if (
      !source.document.uploadFirst ||
      !source.processing ||
      !producer.enqueuePolicyMetadata
    ) {
      const { code, message } = NOT_READY;
      throwError(409, code, message);
    }
    await producer.enqueuePolicyMetadata({
      tenantId: input.organizationId,
      documentId: input.id,
      policyId: source.processing.policyId,
      policyVersionId: source.processing.policyVersionId,
      metadataVersion: POLICY_METADATA_VERSION,
    });
    return { queued: true };
  };
  const process = async (
    payload: MetadataJob,
    progress?: DocumentProgressService,
    retry?: { attempt: number; maxAttempts: number },
  ) => {
    const input: MetadataSelection = {
      identity: { subject: "background-worker" },
      organizationId: payload.tenantId,
      id: payload.documentId,
      background: true,
    };
    const writer = progress ?? apiProgress;
    const progressPayload = {
      tenantId: payload.tenantId,
      documentId: payload.documentId,
    };
    const source = await repository.source(input);
    if (source.removed) {
      const { code, message } = DOCUMENT_ERRORS.POLICY_REMOVED;
      throwError(410, code, message);
    }
    if (
      !source.document.uploadFirst ||
      source.processing?.policyId !== payload.policyId ||
      source.extraction.policyVersionId !== payload.policyVersionId ||
      payload.metadataVersion !== POLICY_METADATA_VERSION
    ) {
      const { code, message } = NOT_READY;
      throwError(409, code, message);
    }
    const record = await repository.claim(input);
    if (!record) {
      await continueChunks(input);
      return {
        status: source.metadata?.status ?? MetadataStatus.REVIEW_REQUIRED,
      };
    }
    await writer?.update({
      payload: progressPayload,
      update: {
        stage: DocumentProgressStage.METADATA_EXTRACTION,
        status: DocumentStageStatus.PROCESSING,
      },
    });
    try {
      const extraction = source.extraction;
      if (
        !extraction.normalizedKey ||
        !extraction.normalizedSha256 ||
        !extraction.normalizedBytes ||
        extraction.storageNamespace !== storage.namespace
      ) {
        const { code, message } = NOT_READY;
        throwError(409, code, message);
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
      const document = normalizedDocumentSchema.parse(
        JSON.parse(bytes.toString("utf8")),
      );
      if (
        document.documentId !== source.document.id ||
        document.sourceSha256 !== source.document.sha256 ||
        document.pipelineVersion !== extraction.pipelineVersion
      ) {
        const { code, message } = CONFLICT;
        throwError(409, code, message);
      }
      const options = {
        document,
        threshold: config.metadataConfidence,
        maximumPages: config.metadataMaximumPages,
        maximumCharacters: config.metadataMaximumCharacters,
      };
      const result = record.extracted ?? extractPolicyMetadata(options);
      const unresolved = REQUIRED_METADATA_FIELDS.filter(
        (field) => result[field].issues.length > 0,
      );
      if (
        !record.extracted &&
        unresolved.length &&
        provider.configured &&
        !record.llmAttempted &&
        (await repository.markLlmAttempted(input))
      ) {
        try {
          const supplemented = await provider.extract({
            excerpts: metadataExcerpts(options),
            fields: unresolved,
          });
          for (const field of unresolved)
            result[field].candidates.push(...supplemented[field].candidates);
          resolveMetadata({ result, threshold: config.metadataConfidence });
        } catch {
          for (const field of unresolved)
            result[field].issues.push("LLM_UNAVAILABLE_OR_UNSUPPORTED");
        }
      }
      const saved = await repository.save({
        ...input,
        token: record.attemptToken,
        extracted: result,
        threshold: config.metadataConfidence,
      });
      await writer?.update({
        payload: progressPayload,
        update: {
          stage: DocumentProgressStage.METADATA_EXTRACTION,
          status:
            saved.status === MetadataStatus.READY
              ? DocumentStageStatus.COMPLETED
              : DocumentStageStatus.REVIEW_REQUIRED,
        },
      });
      await continueChunks(input);
      return { status: saved.status };
    } catch (error) {
      await repository.fail({ ...input, token: record.attemptToken });
      const terminal = !retry || retry.attempt >= retry.maxAttempts;
      await writer?.update({
        payload: progressPayload,
        update: {
          stage: DocumentProgressStage.METADATA_EXTRACTION,
          status: terminal
            ? DocumentStageStatus.FAILED
            : DocumentStageStatus.PROCESSING,
          errorCode: error instanceof AppError ? error.code : "METADATA_FAILED",
        },
      });
      throw error;
    }
  };
  const review = async (input: MetadataReviewInput) => {
    const source = await repository.source(input);
    const record = source.metadata;
    if (
      !record?.extracted ||
      (record.status !== MetadataStatus.REVIEW_REQUIRED &&
        source.policy.status !== "correction_requested") ||
      record.revision !== input.revision
    ) {
      const { code, message } = CONFLICT;
      throwError(409, code, message);
    }
    const result = structuredClone(record.extracted);
    const values: MetadataValues = {
      ...(record.values ??
        (Object.fromEntries(
          METADATA_FIELDS.map((field) => [field, result[field].value]),
        ) as MetadataValues)),
    };
    for (const field of METADATA_FIELDS) {
      if (Object.hasOwn(input.corrections, field)) {
        if (
          source.policy.status !== "correction_requested" &&
          !result[field].issues.length &&
          !(
            record.issues.includes("DUPLICATE_POLICY_VERSION") &&
            ["policyReference", "version"].includes(field)
          )
        ) {
          const { code, message } = INVALID;
          throwError(400, code, message);
        }
        const value = input.corrections[field] ?? null;
        if (
          (REQUIRED_METADATA_FIELDS as readonly string[]).includes(field) &&
          !value
        ) {
          const { code, message } = INVALID;
          throwError(400, code, message);
        }
        if (value && value.length > (field === "title" ? 200 : 100)) {
          const { code, message } = INVALID;
          throwError(400, code, message);
        }
        if (
          value &&
          [
            "effectiveFrom",
            "effectiveUntil",
            "approvalDate",
            "reviewDate",
          ].includes(field) &&
          !/^\d{4}-\d{2}-\d{2}$/.test(value)
        ) {
          const { code, message } = INVALID;
          throwError(400, code, message);
        }
        if (
          value &&
          [
            "effectiveFrom",
            "effectiveUntil",
            "approvalDate",
            "reviewDate",
          ].includes(field) &&
          !metadataDate(value)
        ) {
          const { code, message } = INVALID;
          throwError(400, code, message);
        }
        values[field] = value;
        result[field].value = value;
        result[field].issues = [];
      }
    }
    if (
      values.effectiveUntil &&
      values.effectiveFrom &&
      values.effectiveUntil < values.effectiveFrom
    ) {
      const { code, message } = INVALID;
      throwError(400, code, message);
    }
    const warnings = source.extraction.quality?.warnings ?? [];
    if (
      input.confirmExtraction &&
      warnings.some(
        (warning) =>
          ![
            "LOW_CONFIDENCE",
            "CONFIDENCE_UNAVAILABLE",
            "SPARSE_CONTENT",
            "MISSING_LAYOUT",
          ].includes(warning.code),
      )
    ) {
      const { code, message } = INVALID;
      throwError(422, code, message);
    }
    const saved = await repository.save({
      ...input,
      token: "",
      extracted: result,
      correctedValues: values,
      threshold: config.metadataConfidence,
      extractionConfirmed: input.confirmExtraction,
      review: input,
    });
    await apiProgress?.update({
      payload: { tenantId: input.organizationId, documentId: input.id },
      update: {
        stage: DocumentProgressStage.METADATA_EXTRACTION,
        status:
          saved.status === MetadataStatus.READY
            ? DocumentStageStatus.COMPLETED
            : DocumentStageStatus.REVIEW_REQUIRED,
      },
    });
    await continueChunks(input);
    return { metadata: saved };
  };
  return { inspect, request, process, review };
};
export default createPolicyMetadataService;
