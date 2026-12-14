import type { z } from "zod";

import type { ruleSetSchema } from "@models/policy-rules.model";
import type { AppDatabase } from "@repositories/borrower.repository";
import type { DocumentContext } from "@models/document.model";
import type { FinancialMetric } from "@src/types/financial-metrics.types";
import type { AssessmentSelectionInput } from "@src/types/underwriting-assessment.types";

export type RuleSetDefinition = z.infer<typeof ruleSetSchema>;
export interface RuleSource {
  ruleId: string;
  chunkId: string;
  documentId: string;
  chunkRunId: string;
  policyVersionId: string;
  pageStart: number;
  pageEnd: number;
  sectionPath: string[];
  clauseReference: string | null;
  quote: string;
}
export interface RuleSetSelection extends DocumentContext {
  policyVersionId: string;
  ruleSetId: string;
}
export interface RuleSetCreation extends DocumentContext {
  policyVersionId: string;
  definition: RuleSetDefinition;
  requestKey: string;
}
export interface RuleSetTransition extends RuleSetSelection {
  action: "review" | "activate";
  reason: string;
}
export interface RuleEvaluationInput extends AssessmentSelectionInput {
  ruleSetId?: string;
}
export interface PolicyRulesDependencies {
  allowSelfPolicyApproval?: boolean;
  database: AppDatabase;
}
export interface EvaluateRulesInput {
  definition: RuleSetDefinition;
  metrics: FinancialMetric[];
}

export type RuleSourceRow = Omit<RuleSource, "ruleId" | "quote">;

export type PolicyRulesService = ReturnType<
  typeof import("@services/policyRules.service").default
>;

export interface PolicySourceTransition extends DocumentContext {
  policyVersionId: string;
  action: "approve" | "retire" | "reject" | "request_correction";
  requestKey?: string;
  expectedMetadataRevision?: number;
  effectiveFrom?: string;
  effectiveTo?: string | null;
  reason: string;
}
