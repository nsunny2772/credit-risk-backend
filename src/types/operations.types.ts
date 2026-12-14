import type { AppDatabase } from "@repositories/borrower.repository";
import type { JobProducer } from "@src/types/job.types";
import type { Identity } from "@models/underwriting.model";

export interface QueueInspectionInput {
  organizationId: string;
  state: "failed" | "active" | "waiting" | "delayed";
}
export interface QueueInspection {
  jobs: {
    id: string;
    type: string;
    state: string;
    attempts: number;
    errorCode: string | null;
  }[];
  sampled: true;
  scanned: number;
}
export interface OperationsInput extends QueueInspectionInput {
  identity: Identity;
}
export interface OperationsDependencies {
  database: AppDatabase;
  producer?: JobProducer;
}
export interface LogRedactionInput {
  value: unknown;
  depth?: number;
  seen?: WeakSet<object>;
}

export interface RequestContext {
  requestId: string;
}

export type OperationsService = ReturnType<
  typeof import("@services/operations.service").default
>;
