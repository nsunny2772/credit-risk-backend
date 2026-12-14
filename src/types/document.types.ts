import type createDocumentService from "@services/documentService/document.service";
import type { ExtractionRepository } from "@src/types/extraction.types";
import type { DocumentSelection } from "@models/document.model";
import type { DocumentRecord } from "@models/document.model";
import type { DocumentRepository } from "@src/types/repository.types";
import type { ObjectStorageService } from "@src/types/storage.types";

export interface DocumentServiceDependencies {
  extractions: ExtractionRepository;
  repository: DocumentRepository;
  storage: ObjectStorageService;
}

export interface VerifyDocumentObjectInput {
  document: DocumentRecord;
  storage: ObjectStorageService;
}

export type DocumentService = ReturnType<typeof createDocumentService>;

export interface DocumentDownloadSelection extends DocumentSelection {
  inline?: boolean;
}
