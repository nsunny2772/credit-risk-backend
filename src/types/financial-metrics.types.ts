import type { z } from "zod";

import type {
  financialCalculationSchema,
  financialInputSchema,
} from "@models/financial-metrics.model";
import type { ApplicationSelectionInput } from "@src/types/repository.types";
import type { AppDatabase } from "@repositories/borrower.repository";
import type { ObjectStorageService } from "@src/types/storage.types";
import type { RawPart } from "@src/types/extraction.types";

export type FinancialInput = z.infer<typeof financialInputSchema>;
export type FinancialCalculation = z.infer<typeof financialCalculationSchema>;
export interface FinancialMetric {
  id: string;
  status: "calculated" | "missing_input" | "undefined_denominator";
  unit: "ratio" | "paise";
  value: string | null;
  numerator: string | null;
  denominator: string | null;
  inputTypes: string[];
}
export interface CalculateMetricsInput extends ApplicationSelectionInput {
  calculation: FinancialCalculation;
}
export interface FinancialMetricsDependencies {
  database: AppDatabase;
  storage: ObjectStorageService;
}
export interface FinancialEvidenceArtifact {
  extractionId: string;
  documentId: string;
  normalized: RawPart;
}

export interface FinancialRatioInput {
  id: string;
  numeratorType: import("@constants/financial-metrics.constants").FinancialInputType;
  denominatorType: import("@constants/financial-metrics.constants").FinancialInputType;
}

export type FinancialMetricsService = ReturnType<
  typeof import("@services/financialMetrics.service").default
>;
