import type { ConnectionOptions } from "bullmq";
import type { Logger } from "winston";

import type { MetadataJob } from "@src/types/policy-metadata.types";
import type { DocumentProgressService } from "@src/types/document-progress.types";
import type { BorrowerExtractionJob } from "@src/types/borrower-extraction.types";
import type {
  QueueInspectionInput,
  QueueInspection,
} from "@src/types/operations.types";
import type { AssessmentJob } from "@src/types/underwriting-assessment.types";
import type { EmbeddingJob } from "@src/types/policy-embedding.types";
import type { ChunkJob } from "@src/types/chunking.types";
import type {
  ExtractionPipelineDependencies,
  TextractService,
} from "@src/types/extraction.types";
import type createWorkerService from "@src/workerService/worker.service";
import type { Config } from "@config";
import type { DatabaseSession } from "@connection/database";
import type { DocumentRecord } from "@models/document.model";
import type { AppDatabase } from "@repositories/borrower.repository";
import type { ObjectStorageService } from "@src/types/storage.types";
import type {
  ProcessingStatus,
  JobErrorCategory,
} from "@constants/job.constants";

export interface ProcessPolicyDocumentJob {
  tenantId: string;
  policyId: string;
  policyVersionId: string;
  documentId: string;
}
export interface JobProducer {
  enqueuePolicyMetadata?: (payload: MetadataJob) => Promise<void>;
  ready?: () => Promise<boolean>;
  inspect?: (input: QueueInspectionInput) => Promise<QueueInspection>;
  enqueueAssessment?: (payload: AssessmentJob) => Promise<void>;
  enqueueBorrowerExtraction?: (payload: BorrowerExtractionJob) => Promise<void>;
  enqueuePolicyEmbeddings?: (payload: EmbeddingJob) => Promise<void>;
  enqueuePolicyChunks?: (payload: ChunkJob) => Promise<void>;
  enqueuePolicyDocument: (input: ProcessPolicyDocumentJob) => Promise<void>;
  close: () => Promise<void>;
}
export interface JobProducerDependencies {
  config: Config;
  logger?: Logger;
}
export interface RedisConnectionInput {
  url: string;
  worker?: boolean;
}
export type RedisConnection = ConnectionOptions;
export interface ProcessingRecord extends ProcessPolicyDocumentJob {
  jobId: string;
  status: ProcessingStatus;
  attempt: number;
  token: string | null;
  errorCategory: JobErrorCategory | null;
}
export interface ProcessingRepositoryDependencies {
  database: AppDatabase;
}
export interface ProcessingAttemptInput {
  payload: ProcessPolicyDocumentJob;
  attempt: number;
  token: string;
}
export interface ProcessingFinishInput {
  payload: ProcessPolicyDocumentJob;
  token: string;
  status: ProcessingStatus;
  errorCategory?: JobErrorCategory;
}
export interface ProcessingEnqueueInput {
  identity: { subject: string };
  organizationId: string;
  documentId: string;
}
export interface PolicyProcessingDependencies extends ExtractionPipelineDependencies {
  repository: ProcessingRepository;
}
export interface WorkerDependencies {
  textract?: TextractService;
  config: Config;
  database: AppDatabase;
  storage: ObjectStorageService;
  logger: Logger;
}
export interface PolicyProcessorInput {
  payload: unknown;
  jobId: string;
  attempt: number;
  maxAttempts: number;
  progress?: DocumentProgressService;
}
export interface ProcessingRepository {
  getPayload: (
    input: ProcessingEnqueueInput,
  ) => Promise<ProcessPolicyDocumentJob>;
  markQueued: (input: ProcessingEnqueueInput) => Promise<void>;
  begin: (input: ProcessingAttemptInput) => Promise<DocumentRecord | null>;
  finish: (input: ProcessingFinishInput) => Promise<void>;
  failTerminal: (input: ProcessPolicyDocumentJob) => Promise<void>;
}
export interface RegisterProcessingInput {
  db: DatabaseSession;
  document: DocumentRecord;
}

export interface UploadQueueDependencies {
  producer: JobProducer;
  processingRepository: ProcessingRepository;
}

export interface ProcessPolicyInput extends Omit<
  PolicyProcessorInput,
  "payload"
> {
  payload: ProcessPolicyDocumentJob;
}

export type WorkerService = ReturnType<typeof createWorkerService>;
export interface WorkerHealthInput {
  worker: Pick<WorkerService, "ready">;
}
