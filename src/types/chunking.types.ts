import type { Logger } from "winston";
import type { EntityManager } from "typeorm";

import type { DatabaseSession } from "@connection/database";
import type { DocumentProgressService } from "@src/types/document-progress.types";
import type { MetadataJob } from "@src/types/policy-metadata.types";
import type createPolicyChunkRequestService from "@services/documentService/policyChunkRequest.service";
import type { ProcessingRepository } from "@src/types/job.types";
import type { EmbeddingJob } from "@src/types/policy-embedding.types";
import type { Config } from "@config";
import type {
  NormalizedDocument,
  PolicyElement,
  PolicyTable,
} from "@src/types/extraction.types";
import type {
  ProcessPolicyDocumentJob,
  JobProducer,
} from "@src/types/job.types";
import type { ObjectStorageService } from "@src/types/storage.types";
import type { AppDatabase } from "@repositories/borrower.repository";
import type { DocumentSelection } from "@models/document.model";
import type { PolicyChunkRunEntity } from "@src/entities/policyChunkRun.entity";
import type { PolicyExtractionEntity } from "@src/entities/policyExtraction.entity";
import type { ChunkType } from "@constants/chunking.constants";

export interface TokenCounter {
  version: string;
  count: (text: string) => number;
}
export interface ChunkSettings {
  target: number;
  maximum: number;
  overlap: number;
}
export interface ChunkerDependencies {
  settings: ChunkSettings;
  tokens: TokenCounter;
}
export interface ChunkSource {
  elementId: string;
  start: number;
  end: number;
}
export interface ChunkMetadata {
  sources: ChunkSource[];
  sourceGeometry: {
    elementId: string;
    pageNumber: number;
    geometry: PolicyElement["geometry"];
  }[];
  tableId?: string;
  rowStart?: number;
  rowEnd?: number;
  headerCellIds?: string[];
  cellIds?: string[];
  overlapTokens: number;
}
export interface ChunkDraft {
  chunkIndex: number;
  type: ChunkType;
  text: string;
  searchText: string;
  tokenCount: number;
  pageStart: number;
  pageEnd: number;
  sectionPath: string[];
  heading: string | null;
  clauseReference: string | null;
  sourceElementIds: string[];
  sourceBlockIds: string[];
  metadata: ChunkMetadata;
}
export interface DocumentChunker {
  version: string;
  chunk: (document: NormalizedDocument) => Promise<ChunkDraft[]>;
}
export interface UnitSpan {
  elementId: string;
  sourceStart: number;
  unitStart: number;
  unitEnd: number;
}
export interface ChunkUnit {
  ranges?: UnitSpan[];
  type: ChunkType;
  text: string;
  page: number;
  path: string[];
  sources: ChunkSource[];
  elements: PolicyElement[];
  table?: PolicyTable;
  tableId?: string;
  rowStart?: number;
  rowEnd?: number;
  headerCellIds?: string[];
  cellIds?: string[];
  overlapTokens: number;
  reservedTokens?: number;
}
export interface ValidateChunksInput {
  document: NormalizedDocument;
  chunks: ChunkDraft[];
  tokens: TokenCounter;
  settings: ChunkSettings;
}
export interface ChunkJob extends ProcessPolicyDocumentJob {
  extractionId: string;
  runId: string;
  chunkingVersion: string;
}
export interface PrepareChunksInput {
  payload: ProcessPolicyDocumentJob;
  chunkingVersion: string;
}
export interface ChunkAttempt {
  payload: ChunkJob;
  token: string;
  attempt: number;
}
export interface CompleteChunksInput extends ChunkAttempt {
  chunks: ChunkDraft[];
  durationMs: number;
  tokenizerVersion: string;
  pageCount: number;
}
export interface FailChunksInput extends ChunkAttempt {
  terminal: boolean;
  code: string;
}
export interface ChunkMetrics {
  numberOfChunks: number;
  averageTokensPerChunk: number;
  minimumTokens: number;
  maximumTokens: number;
  tableChunkCount: number;
  pageCount: number;
  processingDuration: number;
}
export interface ChunkSelection extends DocumentSelection {
  runId?: string;
  after?: number;
}
export interface ChunkRepository {
  prepare: (input: PrepareChunksInput) => Promise<ChunkJob | null>;
  begin: (input: ChunkAttempt) => Promise<{
    run: PolicyChunkRunEntity;
    extraction: PolicyExtractionEntity;
  } | null>;
  complete: (input: CompleteChunksInput) => Promise<ChunkMetrics>;
  fail: (input: FailChunksInput) => Promise<void>;
  terminal: (payload: ChunkJob) => Promise<void>;
  inspect: (input: ChunkSelection) => Promise<unknown>;
}
export interface ChunkRepositoryDependencies {
  database: AppDatabase;
}
export interface ChunkServiceDependencies {
  config: Config;
  repository: ChunkRepository;
  storage: ObjectStorageService;
  logger: Logger;
  chunker?: DocumentChunker;
}
export interface ChunkProcessInput {
  payload: unknown;
  jobId: string;
  attempt: number;
  maxAttempts: number;
  progress?: DocumentProgressService;
}
export interface ChunkJobProducer extends JobProducer {
  enqueuePolicyMetadata: (payload: MetadataJob) => Promise<void>;
  ready: NonNullable<JobProducer["ready"]>;
  inspect: NonNullable<JobProducer["inspect"]>;
  enqueueAssessment: NonNullable<JobProducer["enqueueAssessment"]>;
  enqueueBorrowerExtraction: NonNullable<
    JobProducer["enqueueBorrowerExtraction"]
  >;
  enqueuePolicyEmbeddings: (payload: EmbeddingJob) => Promise<void>;
  enqueuePolicyChunks: (payload: ChunkJob) => Promise<void>;
}
export interface ChunkMutation<T> {
  payload: Pick<ProcessPolicyDocumentJob, "tenantId">;
  run: (manager: EntityManager, db: DatabaseSession) => Promise<T>;
}

export interface ChunkRequestDependencies {
  config: Config;
  repository: ChunkRepository;
  processing: ProcessingRepository;
  producer: JobProducer;
}
export type ChunkRequestService = ReturnType<
  typeof createPolicyChunkRequestService
>;
export interface ChunkControllerDependencies {
  repository: ChunkRepository;
  requests: ChunkRequestService;
}
