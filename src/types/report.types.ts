import type { AssessmentSelectionInput } from "@src/types/underwriting-assessment.types";
import type { AppDatabase } from "@repositories/borrower.repository";
import type { ObjectStorageService } from "@src/types/storage.types";
import type { UnderwritingAgentResult } from "@src/types/underwriting-assessment.types";
import type { FinancialMetricRunEntity } from "@src/entities/financialMetricRun.entity";
import type { PolicyRuleEvaluationEntity } from "@src/entities/policyRuleEvaluation.entity";
import type { PolicyRuleSetEntity } from "@src/entities/policyRuleSet.entity";

export interface ReportSnapshot {
  format: string;
  generatedAt: string;
  assessmentId: string;
  applicationRevision: number;
  application: {
    id: string;
    borrowerName: string;
    borrowerType: string;
    productCode: string;
    requestedAmountPaise: string;
    termMonths: number;
    purpose: string;
    currency: string;
  };
  policy: {
    id: string;
    version: string;
    title: string;
    originalSha256: string;
    effectiveFrom: string | null;
    effectiveTo: string | null;
  };
  agents: {
    name: string;
    status: string;
    result: UnderwritingAgentResult | null;
    errorCode: string | null;
  }[];
  metrics: FinancialMetricRunEntity["result"] | null;
  financialInputs: FinancialMetricRunEntity["inputs"] | null;
  scoring: PolicyRuleEvaluationEntity["result"] | null;
  ruleSet: {
    id: string;
    version: string;
    definition: PolicyRuleSetEntity["definition"];
    sources: PolicyRuleSetEntity["sources"];
  } | null;
  humanReview: {
    eventId: string;
    action: string;
    reason: string;
    actor: string;
    recordedAt: string;
    acknowledgedLimitations: boolean;
  };
  warnings: string[];
}
export interface ReportDependencies {
  database: AppDatabase;
  storage: ObjectStorageService;
}
export interface ReportCreation extends AssessmentSelectionInput {
  requestKey: string;
}
export interface ReportSelection extends AssessmentSelectionInput {
  reportId: string;
}
export interface ReportPreparedInput extends ReportCreation {
  storageNamespace: string;
}
export type ReportService = ReturnType<
  typeof import("@services/report.service").default
>;
