import type { Identity } from "@models/underwriting.model";
import type {
  AssessmentAgentRole,
  AssessmentToolName,
} from "@constants/assessment-tools.constants";
import type { AppDatabase } from "@repositories/borrower.repository";
import type {
  ApplicationRepository,
  DocumentRepository,
} from "@src/types/repository.types";
import type { FinancialMetricsService } from "@src/types/financial-metrics.types";
import type { PolicyRetrievalService } from "@src/types/policy-retrieval.types";

export interface AssessmentToolContext {
  identity: Identity;
  organizationId: string;
  applicationId: string;
  policyVersionId: string;
  assessmentDate: string;
  agent: AssessmentAgentRole;
  expectedApplicationRevision?: number;
  metricRunId?: string | null;
}
export interface AssessmentToolsDependencies {
  context: AssessmentToolContext;
  database: AppDatabase;
  applications: ApplicationRepository;
  documents: DocumentRepository;
  metrics: FinancialMetricsService;
  policies: PolicyRetrievalService;
}
export interface AssessmentToolCall {
  name: AssessmentToolName;
  arguments: unknown;
}
export interface AssessmentToolAuditInput {
  context: AssessmentToolContext;
  name: AssessmentToolName;
  outcome: "requested" | "succeeded" | "failed";
  call: number;
}
export interface AssessmentToolAuditDependencies {
  database: AppDatabase;
}
export interface AssessmentToolResult {
  status: "ok" | "error" | "unknown";
  code?: string;
  data?: unknown;
}
