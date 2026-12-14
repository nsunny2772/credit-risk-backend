import type { DocumentDownloadSelection } from "@src/types/document.types";
import { DOCUMENT_ERRORS } from "@constants/upload-document.constants";
import {
  publicDocument,
  DocumentMimeType,
  DocumentStatus,
  maxDocumentBytes,
  type DocumentContext,
  type DocumentSelection,
  type ListDocumentsInput,
} from "@models/document.model";
import type { DocumentServiceDependencies } from "@src/types/document.types";
import { throwError } from "@utils/throw-error";
import { verifyDocumentObject } from "@utils/verify-document-object";
import {
  MAX_NORMALIZED_BYTES,
  EXTRACTION_ERRORS,
} from "@constants/extraction.constants";
import { normalizedDocumentSchema } from "@models/extraction.model";
import type {
  InspectExtractionInput,
  InspectRawInput,
} from "@src/types/extraction.types";
import { readExtractionArtifact } from "@utils/policyExtraction.utils";

const { EXTRACTION_NOT_READY, EXTRACTION_INTEGRITY } = EXTRACTION_ERRORS;
const { DOCUMENT_NOT_STORED } = DOCUMENT_ERRORS;

const createDocumentService = ({
  repository,
  storage,
  extractions,
}: DocumentServiceDependencies) => {
  const getUploadCapabilities = async (context: DocumentContext) => {
    await repository.access(context);
    return {
      storage: storage.configured ? "configured" : "not_configured",
      maxBytes: maxDocumentBytes,
      policyFormats: [DocumentMimeType.PDF],
      borrowerFormats: [],
    };
  };

  const listDocuments = async (input: ListDocumentsInput) => {
    const { documents, nextCursor } = await repository.list(input);
    const attachments = documents.map(publicDocument);
    return { attachments, nextCursor };
  };

  const getDownloadUrl = async (input: DocumentDownloadSelection) => {
    const document = await repository.find(input);
    if (document.status !== DocumentStatus.STORED) {
      const { code, message } = DOCUMENT_NOT_STORED;
      throwError(409, code, message);
    }
    await verifyDocumentObject({ document, storage });
    if (input.inline && document.mediaType !== DocumentMimeType.PDF) {
      throwError(
        400,
        "INVALID_DOCUMENT_VIEW",
        "Only verified PDF documents can be viewed inline",
      );
    }
    const result = await storage.createPresignedDownloadUrl({
      key: document.objectKey,
      fileName: document.fileName,
      ...(input.inline ? { disposition: "inline" as const } : {}),
    });
    return result;
  };

  const inspect = async (input: InspectExtractionInput) => {
    const original = await repository.find(input);
    const record = await extractions.findForAnalyst(input);
    if (
      !record?.normalizedKey ||
      !record.normalizedSha256 ||
      !record.normalizedBytes
    ) {
      const { code, message } = EXTRACTION_NOT_READY;
      throwError(409, code, message);
    }
    if (record.storageNamespace !== storage.namespace) {
      const { code, message } = EXTRACTION_INTEGRITY;
      throwError(503, code, message);
    }
    const body = await readExtractionArtifact({
      storage,
      part: {
        key: record.normalizedKey,
        sha256: record.normalizedSha256,
        bytes: record.normalizedBytes,
      },
      maxBytes: MAX_NORMALIZED_BYTES,
    });
    const document = normalizedDocumentSchema.parse(
      JSON.parse(body.toString("utf8")),
    );
    if (
      document.documentId !== input.id ||
      document.sourceSha256 !== original.sha256 ||
      document.pipelineVersion !== record.pipelineVersion
    ) {
      const { code, message } = EXTRACTION_INTEGRITY;
      throwError(503, code, message);
    }
    const page = document.pages.find((page) => page.pageNumber === input.page);
    if (!page) {
      const { code, message } = EXTRACTION_NOT_READY;
      throwError(404, code, message);
    }
    return {
      documentId: record.documentId,
      pipelineVersion: record.pipelineVersion,
      parser: document.parser,
      parserVersion: record.parserVersion,
      quality: record.quality,
      page,
      totalPages: document.pages.length,
      rawPartCount: record.rawParts.length,
    };
  };
  const rawDownload = async (input: InspectRawInput) => {
    await repository.find(input);
    const record = await extractions.findForAnalyst(input);
    const part = record?.rawParts[input.part - 1];
    if (!record || !part) {
      const { code, message } = EXTRACTION_NOT_READY;
      throwError(404, code, message);
    }
    if (record.storageNamespace !== storage.namespace) {
      const { code, message } = EXTRACTION_INTEGRITY;
      throwError(503, code, message);
    }
    const download = await storage.createPresignedDownloadUrl({
      key: part.key,
      fileName: `textract-${input.id}-part-${input.part}.json`,
    });
    return { ...download, sha256: part.sha256, byteSize: part.bytes };
  };

  const remove = async (input: DocumentSelection) => {
    const result = await repository.remove(input);
    return result;
  };
  const assertActive = async (input: DocumentSelection) => {
    await repository.assertActive(input);
  };
  return {
    getUploadCapabilities,
    remove,
    assertActive,
    listDocuments,
    getDownloadUrl,
    inspect,
    rawDownload,
  };
};
export default createDocumentService;
