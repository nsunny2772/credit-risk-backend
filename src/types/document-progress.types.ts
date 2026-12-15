import type { Logger } from "winston";

import type {
  DocumentProgressStage,
  DocumentStageStatus,
  DocumentOverallStatus,
} from "@constants/document-progress.constants";
import type { Identity } from "@models/underwriting.model";
import type { AppDatabase } from "@repositories/borrower.repository";

export interface DocumentProgressPayload {
  tenantId: string;
  documentId: string;
}

export interface DocumentProgressUpdateInput {
  payload: DocumentProgressPayload;
  update: {
    stage: DocumentProgressStage;
    status: DocumentStageStatus;
    errorCode?: string | null;
  };
}

export interface DocumentProgressStageSnapshot {
  stage: DocumentProgressStage;
  status: DocumentStageStatus;
  errorCode: string | null;
  startedAt: string | null;
  completedAt: string | null;
  updatedAt: string;
}

export interface DocumentProgressFailure {
  stage: DocumentProgressStage;
  code: string;
  message: string;
  at: string;
}

export interface DocumentProgressSnapshot {
  documentId: string;
  overallStatus: DocumentOverallStatus;
  currentStage: DocumentProgressStage;
  stage: DocumentProgressStage;
  status: DocumentStageStatus;
  stages: DocumentProgressStageSnapshot[];
  startedAt: string;
  completedAt: string | null;
  updatedAt: string;
  message: string;
  failure: DocumentProgressFailure | null;
  metadataStatus: string | null;
  reviewRequired: boolean;
}

export interface DocumentProgressNotice {
  organizationId: string;
  event: DocumentProgressSnapshot;
}

export interface DocumentProgressStatusInput {
  identity: Identity;
  organizationId: string;
  documentId: string;
}

export interface DocumentProgressPublish {
  (notice: DocumentProgressNotice): Promise<void> | void;
}

export interface DocumentProgressDependencies {
  database: AppDatabase;
  logger?: Logger;
  publish?: DocumentProgressPublish;
}

export interface DocumentProgressRepositoryDependencies {
  database: AppDatabase;
}

export interface DocumentProgressService {
  update: (
    input: DocumentProgressUpdateInput,
  ) => Promise<DocumentProgressSnapshot | null>;
  status: (
    input: DocumentProgressStatusInput,
  ) => Promise<DocumentProgressSnapshot>;
}

export interface DocumentProgressRepository {
  record: (
    input: DocumentProgressUpdateInput,
  ) => Promise<DocumentProgressSnapshot | null>;
  snapshot: (
    input: DocumentProgressStatusInput,
  ) => Promise<DocumentProgressSnapshot>;
}

export interface DocumentEventsDependencies {
  config: import("@config").Config;
  logger: Logger;
}

export interface DocumentEventsService {
  enabled: boolean;
  publish: (notice: DocumentProgressNotice) => void;
  subscribe: (input: DocumentStreamInput) => DocumentStream;
  close: () => Promise<void>;
}

export interface DocumentStreamInput {
  organizationId: string;
  documentId: string;
  response: import("express").Response;
  initial: DocumentProgressSnapshot;
}

export interface DocumentStream {
  close: () => void;
}
