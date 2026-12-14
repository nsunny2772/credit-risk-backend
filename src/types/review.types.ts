import type { EntityManager } from "typeorm";

import type { AssessmentSelectionInput } from "@src/types/underwriting-assessment.types";
import type { ReviewAction } from "@constants/review.constants";
import type { AppDatabase } from "@repositories/borrower.repository";

export interface ReviewDependencies {
  database: AppDatabase;
}
export interface ReviewActionInput extends AssessmentSelectionInput {
  action: ReviewAction;
  reason: string;
  expectedRevision: number;
  acknowledgeLimitations: boolean;
  requestKey: string;
}
export interface ReviewHistoryInput extends AssessmentSelectionInput {
  beforeRevision?: number;
}
export interface ReviewSnapshotInput {
  manager: EntityManager;
  organizationId: string;
  applicationId: string;
  assessmentId: string;
}
export type ReviewService = ReturnType<
  typeof import("@services/review.service").default
>;
