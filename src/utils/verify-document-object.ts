import { DOCUMENT_ERRORS } from "@constants/upload-document.constants";
import type { VerifyDocumentObjectInput } from "@src/types/document.types";
import { throwError } from "@utils/throw-error";

const { STORAGE_MISMATCH, UPLOAD_NOT_FOUND, UPLOAD_METADATA_MISMATCH } =
  DOCUMENT_ERRORS;

export const verifyDocumentObject = async ({
  document,
  storage,
}: VerifyDocumentObjectInput) => {
  if (document.storageNamespace !== storage.namespace) {
    const { code, message } = STORAGE_MISMATCH;
    throwError(503, code, message);
  }
  const object = await storage.getObjectMetadata(document.objectKey);
  if (!object) {
    const { code, message } = UPLOAD_NOT_FOUND;
    throwError(409, code, message);
  }
  if (
    object.byteSize !== document.byteSize ||
    object.contentType !== document.mediaType ||
    object.checksumSha256 !==
      Buffer.from(document.sha256, "hex").toString("base64") ||
    object.metadata.documentid !== document.id ||
    object.metadata.organizationid !== document.organizationId ||
    object.metadata.sha256 !== document.sha256
  ) {
    const { code, message } = UPLOAD_METADATA_MISMATCH;
    throwError(409, code, message);
  }
};
