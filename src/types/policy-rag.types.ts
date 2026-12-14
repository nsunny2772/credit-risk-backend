import type { Config } from "@config";
import type {
  PolicyRetrievalInput,
  PolicyRetrievalService,
  PolicyPassage,
} from "@src/types/policy-retrieval.types";

export interface PolicyAnswerInput {
  query: string;
  passages: PolicyPassage[];
}
export interface PolicyClaim {
  text: string;
  citations: { chunkId: string; quote: string }[];
}
export interface PolicyAnswer {
  status: "answered" | "insufficient_evidence";
  claims: PolicyClaim[];
}
export interface PolicyAnswerProvider {
  configured: boolean;
  model: string;
  answer: (input: PolicyAnswerInput) => Promise<PolicyAnswer>;
}
export interface PolicyAnswerDependencies {
  config: Config;
}
export interface PolicyRagDependencies {
  retrieval: PolicyRetrievalService;
  provider: PolicyAnswerProvider;
}
export interface PolicyRagService {
  answer: (input: PolicyRetrievalInput) => Promise<{
    status: PolicyAnswer["status"];
    claims: PolicyClaim[];
    sources: PolicyPassage[];
    model: string;
    profile: string;
  }>;
}
export interface RetrievalJudgment {
  id: string;
  relevantChunkIds: string[];
  retrievedChunkIds: string[];
  latencyMs: number;
}

export interface PolicyRetrievalControllerDependencies {
  service: PolicyRetrievalService;
  rag: PolicyRagService;
}
