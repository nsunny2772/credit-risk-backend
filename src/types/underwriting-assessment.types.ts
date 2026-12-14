import type { z } from "zod";

import type {
  AssessmentAgentRole,
  AssessmentToolName,
} from "@constants/assessment-tools.constants";
import type { underwritingAgentResultSchema } from "@models/underwriting-assessment.model";
import type { ApplicationSelectionInput } from "@src/types/repository.types";
import type { AppDatabase } from "@repositories/borrower.repository";
import type { Config } from "@config";
import type { ObjectStorageService } from "@src/types/storage.types";
import type { JobProducer } from "@src/types/job.types";
import type { UnderwritingAssessmentEntity } from "@src/entities/underwritingAssessment.entity";
import type { PolicyPassage } from "@src/types/policy-retrieval.types";
import type createAssessmentTools from "@services/assessmentTools.service";

export type UnderwritingAgentResult = z.infer<
  typeof underwritingAgentResultSchema
> & { policySources?: PolicyPassage[] };
export interface UnderwritingAgentState {
  status: "pending" | "running" | "completed" | "failed";
  token: string | null;
  result: UnderwritingAgentResult | null;
  errorCode: string | null;
}
export type UnderwritingAgents = Record<
  AssessmentAgentRole,
  UnderwritingAgentState
>;
export interface AssessmentJob {
  tenantId: string;
  assessmentId: string;
}
export interface AssessmentStartInput extends ApplicationSelectionInput {
  policyVersionId: string;
  assessmentDate: string;
  requestKey: string;
  model: string;
  retry?: { assessmentId: string; agent: AssessmentAgentRole };
}
export interface AssessmentRetryInput extends ApplicationSelectionInput {
  assessmentId: string;
  agent: AssessmentAgentRole;
  requestKey: string;
}
export interface AssessmentSelectionInput extends ApplicationSelectionInput {
  assessmentId: string;
}
export interface AssessmentAgentMutation {
  payload: AssessmentJob;
  agent: AssessmentAgentRole;
  token: string;
  result?: UnderwritingAgentResult;
  errorCode?: string;
}
export interface UnderwritingAssessmentDependencies {
  database: AppDatabase;
  config: Config;
  storage: ObjectStorageService;
}
export interface UnderwritingAssessmentApiDependencies extends UnderwritingAssessmentDependencies {
  producer?: JobProducer;
}
export interface UnderwritingAgentInput {
  assessmentId: string;
  agent: AssessmentAgentRole;
  tools: ReturnType<typeof createAssessmentTools>;
  model: string;
}
export interface AssessmentRepositoryDependencies {
  database: AppDatabase;
}
export interface AssessmentAgentClaimInput {
  payload: AssessmentJob;
  agent: AssessmentAgentRole;
}
export type UnderwritingAssessment = UnderwritingAssessmentEntity;

export interface AssessmentMutation<T> {
  payload: AssessmentJob;
  run: (
    record: UnderwritingAssessmentEntity,
    manager: import("typeorm").EntityManager,
  ) => Promise<T>;
}

export type UnderwritingAssessmentService = ReturnType<
  typeof import("@services/underwritingAssessment.service").default
>;

export interface AssessmentToolSchemaInput {
  name: AssessmentToolName;
  model: string;
}
