import type { JobProducer, ProcessingRepository } from "@src/types/job.types";
import type createUploadService from "@services/uploadService/uploadFiles.service";
import type { DocumentRepository } from "@src/types/repository.types";
import type { DocumentProgressService } from "@src/types/document-progress.types";
import type { ObjectStorageService } from "@src/types/storage.types";

export interface UploadServiceDependencies {
  repository: DocumentRepository;
  storage: ObjectStorageService;
  producer: JobProducer;
  processingRepository: ProcessingRepository;
  progress?: DocumentProgressService;
}

export type UploadService = ReturnType<typeof createUploadService>;
