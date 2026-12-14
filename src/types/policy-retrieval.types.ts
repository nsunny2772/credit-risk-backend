import type { Identity } from "@models/underwriting.model";
import type { AppDatabase } from "@repositories/borrower.repository";
import type { PolicyEmbeddingProvider } from "@src/types/policy-embedding.types";

export interface PolicyRetrievalInput {
  identity: Identity;
  organizationId: string;
  policyVersionId?: string;
  productCode: string;
  assessmentDate?: string;
  query: string;
  topK?: number;
}
export interface PolicyRetrievalDependencies {
  database: AppDatabase;
  provider: PolicyEmbeddingProvider;
}
export interface PolicyPassage {
  policyTitle: string;
  organizationId: string;
  policyId: string;
  policyVersionId: string;
  policyVersion: string;
  documentId: string;
  chunkId: string;
  chunkRunId: string;
  embeddingRunId: string;
  text: string;
  score: number;
  sectionPath: string[];
  clauseReference: string | null;
  pageStart: number;
  pageEnd: number;
  sourceElementIds: string[];
  sourceBlockIds: string[];
}
export interface PolicyRetrievalService {
  search: (
    input: PolicyRetrievalInput,
  ) => Promise<{ profile: string; passages: PolicyPassage[] }>;
}
