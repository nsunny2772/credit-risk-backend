import type { DocumentRecord } from "@models/document.model";
import type { DocumentMappingInput } from "@src/types/repository.types";

export const mapDocumentEntity = ({
  document,
  processingStatus = "not_started",
}: DocumentMappingInput): DocumentRecord => {
  const { requestKey, requestHash, createdAt, storedAt, ...fields } = document;
  void requestKey;
  void requestHash;
  return {
    ...fields,
    createdAt: createdAt.toISOString(),
    storedAt: storedAt?.toISOString() ?? null,
    processingStatus,
  };
};
