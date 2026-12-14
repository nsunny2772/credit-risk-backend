import type { EntityManager } from "typeorm";
import type {
  Block,
  GetDocumentAnalysisCommandOutput,
  TextractClient,
} from "@aws-sdk/client-textract";
import type { Logger } from "winston";
import type { z } from "zod";

import type { DatabaseSession } from "@connection/database";
import type { Config } from "@config";
import type { DocumentRecord, DocumentSelection } from "@models/document.model";
import type {
  normalizedDocumentSchema,
  elementSchema,
  tableSchema,
  warningSchema,
  extractionQualitySchema,
  rawPartSchema,
} from "@models/extraction.model";
import type { ProcessPolicyDocumentJob } from "@src/types/job.types";
import type { ObjectStorageService } from "@src/types/storage.types";
import type { PolicyExtractionEntity } from "@src/entities/policyExtraction.entity";
import type { AppDatabase } from "@repositories/borrower.repository";
import type {
  ProcessingStatus,
  JobErrorCategory,
} from "@constants/job.constants";

export type NormalizedDocument = z.infer<typeof normalizedDocumentSchema>;
export type PolicyElement = z.infer<typeof elementSchema>;
export type PolicyTable = z.infer<typeof tableSchema>;
export type ExtractionWarning = z.infer<typeof warningSchema>;
export type ExtractionQuality = z.infer<typeof extractionQualitySchema>;
export type RawPart = z.infer<typeof rawPartSchema>;
export interface TextractStartInput {
  bucket: string;
  key: string;
  clientRequestToken: string;
}
export interface TextractGetInput {
  jobId: string;
  nextToken?: string;
}
export interface TextractService {
  start: (input: TextractStartInput) => Promise<string>;
  get: (input: TextractGetInput) => Promise<GetDocumentAnalysisCommandOutput>;
}
export interface TextractServiceDependencies {
  config: Config;
  client?: TextractClient;
}
export interface NormalizeTextractInput {
  documentId: string;
  sourceSha256: string;
  pipelineVersion: string;
  responses: GetDocumentAnalysisCommandOutput[];
}
export interface NormalizeTextractResult {
  document: NormalizedDocument;
  warnings: ExtractionWarning[];
}
export interface ValidateExtractionInput extends NormalizeTextractResult {
  responses: GetDocumentAnalysisCommandOutput[];
  config: Config;
  durationMs: number;
}
export interface ExtractionAttempt {
  payload: ProcessPolicyDocumentJob;
  token: string;
  pipelineVersion: string;
}
export interface EnsureAnalysisInput extends ExtractionAttempt {
  document: DocumentRecord;
  clientRequestToken: string;
}
export interface PersistJobInput extends ExtractionAttempt {
  textractJobId: string;
}
export interface CaptureResponseInput extends ExtractionAttempt {
  expectedNextToken: string | null;
  part?: RawPart;
  nextToken: string | null;
  textractStatus: string;
  pageCount?: number;
}
export interface CompleteExtractionInput extends ExtractionAttempt {
  normalized: RawPart;
  quality: ExtractionQuality;
  parserVersion: string;
}
export interface StageInput extends ExtractionAttempt {
  status: ProcessingStatus;
}
export interface ExtractionRepository {
  ensure: (input: EnsureAnalysisInput) => Promise<PolicyExtractionEntity>;
  recordStarted: (input: PersistJobInput) => Promise<void>;
  reserveGet: (input: ExtractionAttempt) => Promise<number>;
  capture: (input: CaptureResponseInput) => Promise<void>;
  complete: (input: CompleteExtractionInput) => Promise<void>;
  stage: (input: StageInput) => Promise<void>;
  findForAnalyst: (
    input: DocumentSelection,
  ) => Promise<PolicyExtractionEntity | null>;
}
export interface ExtractionRepositoryDependencies {
  database: AppDatabase;
}
export interface ExtractionPipelineDependencies {
  config: Config;
  textract: TextractService;
  extractions: ExtractionRepository;
  storage: ObjectStorageService;
  logger: Logger;
}
export interface RunExtractionInput extends ExtractionAttempt {
  document: DocumentRecord;
  startedAt: number;
}
export interface InspectExtractionInput extends DocumentSelection {
  page: number;
}
export interface ExtractionArtifactInput {
  policyId: string;
  policyVersionId: string;
  pipelineVersion: string;
  sha256: string;
  artifact: "raw" | "normalized";
}
export interface AnalysisSessionInput {
  payload: ProcessPolicyDocumentJob;
  pipelineVersion: string;
}
export interface ProcessingErrorInput {
  error: unknown;
}
export interface ParsedArtifactInput {
  storage: ObjectStorageService;
  part: RawPart;
  maxBytes: number;
}
export interface ExtractionFailure {
  status: ProcessingStatus;
  category: JobErrorCategory;
}

export interface ExtractionMutation<T> {
  attempt: ExtractionAttempt;
  run: (manager: EntityManager, db: DatabaseSession) => Promise<T>;
}
export interface LoadExtractionInput {
  manager: EntityManager;
  attempt: ExtractionAttempt;
}

export interface BlockGeometryInput {
  block: Block;
}
export interface BlockRelationsInput extends BlockGeometryInput {
  type?: string;
}

export interface SaveArtifactInput {
  attempt: ExtractionAttempt;
  body: Buffer;
  artifact: "raw" | "normalized";
}

export interface InspectRawInput extends DocumentSelection {
  part: number;
}
