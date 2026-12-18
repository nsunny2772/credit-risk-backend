import type { BedrockRuntimeClient } from "@aws-sdk/client-bedrock-runtime";
import type { EntityManager } from "typeorm";
import type { Logger } from "winston";

import type { JobProducer } from "@src/types/job.types";
import type createPolicyEmbeddingApiService from "@services/policyEmbeddingService/api.service";
import type { Config } from "@config";
import type { DocumentSelection } from "@models/document.model";
import type { AppDatabase } from "@repositories/borrower.repository";
import type { PolicyEmbeddingRunEntity } from "@src/entities/policyEmbeddingRun.entity";
import type { PolicyDocumentChunkEntity } from "@src/entities/policyDocumentChunk.entity";
import type { EmbeddingInputType } from "@constants/policy-embedding.constants";

export interface EmbeddingProfile {
  id: string;
  provider: string;
  model: string;
  modelVersion: string;
  dimensions: number;
}
export interface EmbedTextsInput {
  texts: string[];
  inputType: EmbeddingInputType;
}
export interface PolicyEmbeddingProvider {
  profile: EmbeddingProfile;
  configured: boolean;
  embed: (input: EmbedTextsInput) => Promise<number[][]>;
}
export interface PolicyEmbeddingProviderDependencies {
  config: Config;
  request?: typeof fetch;
  bedrockClient?: BedrockRuntimeClient;
}
export interface EmbeddingSelection extends DocumentSelection {
  chunkRunId: string;
}
export interface AcceptChunksInput extends EmbeddingSelection {
  reason: string;
}
export interface PrepareEmbeddingsInput extends EmbeddingSelection {
  profile: EmbeddingProfile;
}
export interface EmbeddingJob {
  runId: string;
}
export interface EmbeddingAttempt {
  payload: EmbeddingJob;
  token: string;
}
export interface PersistEmbeddingBatchInput extends EmbeddingAttempt {
  chunks: PolicyDocumentChunkEntity[];
  vectors: number[][];
}
export interface EmbeddingRepositoryDependencies {
  database: AppDatabase;
}
export interface LocalPolicyIndexingDependencies {
  repository: EmbeddingRepository;
  provider: PolicyEmbeddingProvider;
  producer: JobProducer;
}
export interface EmbeddingRepository {
  accept: (
    input: AcceptChunksInput,
  ) => Promise<{ id: string; chunkRunId: string }>;
  prepare: (input: PrepareEmbeddingsInput) => Promise<EmbeddingJob>;
  begin: (
    input: EmbeddingAttempt,
  ) => Promise<(PolicyEmbeddingRunEntity & { chunkCount: number }) | null>;
  pending: (
    input: EmbeddingAttempt & { limit: number },
  ) => Promise<PolicyDocumentChunkEntity[]>;
  persist: (input: PersistEmbeddingBatchInput) => Promise<void>;
  finish: (input: EmbeddingAttempt) => Promise<boolean>;
  fail: (
    input: EmbeddingAttempt & { terminal: boolean; code: string },
  ) => Promise<void>;
  terminal: (payload: EmbeddingJob) => Promise<void>;
  inspect: (input: DocumentSelection) => Promise<unknown>;
}
export interface EmbeddingServiceDependencies {
  config: Config;
  repository: EmbeddingRepository;
  provider: PolicyEmbeddingProvider;
  logger: Logger;
}
export interface EmbeddingProcessInput {
  payload: unknown;
  jobId: string;
  attempt: number;
  maxAttempts: number;
}

export interface EmbeddingMutation<T> {
  run: (manager: EntityManager) => Promise<T>;
}
export interface CurrentAcceptanceInput {
  manager: EntityManager;
  documentId: string;
}
export interface EmbeddingLoadInput extends EmbeddingAttempt {
  manager: EntityManager;
}

export interface PolicyEmbeddingApiDependencies {
  repository: EmbeddingRepository;
  provider: PolicyEmbeddingProvider;
  producer: JobProducer;
}
export type PolicyEmbeddingApiService = ReturnType<
  typeof createPolicyEmbeddingApiService
>;
