import type { Request, Response } from "express";
import type { EntityManager } from "typeorm";

import type createPolicyMetadataService from "@services/documentService/policyMetadata.service";
import type { PolicyExtractionEntity } from "@src/entities/policyExtraction.entity";
import type { Config } from "@config";
import type { AppDatabase } from "@repositories/borrower.repository";
import type { DocumentProgressService } from "@src/types/document-progress.types";
import type { NormalizedDocument } from "@src/types/extraction.types";
import type { DocumentSelection } from "@models/document.model";
import type {
  JobProducer,
  ProcessPolicyDocumentJob,
} from "@src/types/job.types";
import type { ObjectStorageService } from "@src/types/storage.types";
import type {
  METADATA_FIELDS,
  MetadataMethod,
} from "@constants/policy-metadata.constants";

export type MetadataField = (typeof METADATA_FIELDS)[number];
export interface MetadataEvidence {
  pageNumber: number;
  elementId: string;
  sourceBlockIds: string[];
  quote: string;
  method: MetadataMethod;
  confidence: number;
  model?: string;
}
export interface MetadataCandidate {
  value: string;
  evidence: MetadataEvidence;
}
export interface MetadataFieldResult {
  value: string | null;
  confidence: number;
  evidence: MetadataEvidence[];
  candidates: MetadataCandidate[];
  issues: string[];
}
export type MetadataResult = Record<MetadataField, MetadataFieldResult>;
export type MetadataValues = Record<MetadataField, string | null>;
export interface MetadataExtractionInput {
  document: NormalizedDocument;
  threshold: number;
  maximumPages: number;
  maximumCharacters: number;
}
export interface MetadataExcerpt {
  elementId: string;
  pageNumber: number;
  text: string;
  confidence: number | null;
  sourceBlockIds: string[];
}
export interface MetadataProviderInput {
  excerpts: MetadataExcerpt[];
  fields: MetadataField[];
}
export interface MetadataProvider {
  configured: boolean;
  model: string;
  extract: (input: MetadataProviderInput) => Promise<MetadataResult>;
}
export interface MetadataDependencies {
  config: Config;
  database: AppDatabase;
  storage: ObjectStorageService;
  producer: JobProducer;
  provider?: MetadataProvider;
  progress?: DocumentProgressService;
}
export interface MetadataReviewInput extends DocumentSelection {
  revision: number;
  corrections: Partial<MetadataValues>;
  reason: string;
  confirmExtraction: boolean;
}
export interface MetadataJob extends ProcessPolicyDocumentJob {
  metadataVersion: string;
}

export interface MetadataProviderDependencies {
  config: Config;
}
export interface ResolveMetadataInput {
  result: MetadataResult;
  threshold: number;
}
export interface MetadataSelection extends DocumentSelection {
  background?: boolean;
}
export interface MetadataSaveInput extends MetadataSelection {
  token: string;
  extracted: MetadataResult;
  threshold: number;
  extractionConfirmed?: boolean;
  correctedValues?: MetadataValues;
  review?: MetadataReviewInput;
}

export interface MetadataChunkEligibilityInput {
  manager: EntityManager;
  extraction: PolicyExtractionEntity | null;
}

export interface MetadataFailureInput extends MetadataSelection {
  token: string;
}

export type MetadataService = ReturnType<typeof createPolicyMetadataService>;
export interface MetadataControllerContext {
  request: Request;
  response: Response;
}

export interface MetadataRepositoryDependencies {
  database: AppDatabase;
}
export interface MetadataOperation<T> {
  input: MetadataSelection;
  operation: (db: import("@connection/database").DatabaseSession) => Promise<T>;
}
export interface MetadataLabelInput {
  field: MetadataField;
  text: string;
}
