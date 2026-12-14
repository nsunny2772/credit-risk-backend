import type { DeepPartial } from "typeorm";

import type { DocumentSelection } from "@models/document.model";
import type { Config } from "@config";
import type { AppDatabase } from "@repositories/borrower.repository";
import type { BorrowerExtractionEntity } from "@src/entities/borrowerExtraction.entity";
import type { DocumentEntity } from "@src/entities/document.entity";
import type { TextractService } from "@src/types/extraction.types";
import type { ObjectStorageService } from "@src/types/storage.types";
import type { JobProducer } from "@src/types/job.types";

export interface BorrowerExtractionJob {
  tenantId: string;
  runId: string;
}
export interface BorrowerExtractionUpdate {
  payload: BorrowerExtractionJob;
  token: string;
  changes: DeepPartial<BorrowerExtractionEntity>;
}
export interface BorrowerExtractionRepository {
  request: (input: DocumentSelection) => Promise<BorrowerExtractionJob>;
  inspect: (input: DocumentSelection) => Promise<BorrowerExtractionEntity[]>;
  load: (
    payload: BorrowerExtractionJob,
  ) => Promise<{ record: BorrowerExtractionEntity; document: DocumentEntity }>;
  update: (input: BorrowerExtractionUpdate) => Promise<void>;
}
export interface BorrowerExtractionRepositoryDependencies {
  database: AppDatabase;
}
export interface BorrowerProcessingDependencies {
  repository: BorrowerExtractionRepository;
  config: Config;
  storage: ObjectStorageService;
  textract: TextractService;
}
export interface BorrowerExtractionApiDependencies {
  repository: BorrowerExtractionRepository;
  producer: JobProducer;
  storage: ObjectStorageService;
}
export interface BorrowerExtractionApi {
  request: (
    input: DocumentSelection,
  ) => Promise<{ accepted: boolean; runId: string }>;
  inspect: (
    input: DocumentSelection,
  ) => Promise<{ extractions: BorrowerExtractionSummary[] }>;
}

export interface BorrowerExtractionSummary {
  id: string;
  documentId: string;
  pipelineVersion: string;
  status: BorrowerExtractionEntity["status"];
  errorCode: string | null;
  sourceSha256: string;
  normalized: { url: string; expiresAt: string; sha256: string } | null;
  verificationStatus: "unverified";
}
