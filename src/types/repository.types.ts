import type createApplicationRepository from "@repositories/application.repository";
import type createDocumentRepository from "@repositories/document.repository";

import type { DatabaseSession } from "@src/types/database.types";
import type {
  TenantContext,
  Identity,
  NewApplication,
} from "@models/underwriting.model";
import type { DocumentEntity } from "@src/types/entity.types";
import type {
  InitializeUploadInput,
  DocumentSelection,
} from "@models/document.model";
import type { ProcessingStatus } from "@constants/job.constants";

export interface AuditInput {
  db: DatabaseSession;
  actor: TenantContext;
  action: string;
  resourceId: string;
  details?: object;
}
export interface FindDocumentInput {
  db: DatabaseSession;
  organizationId: string;
  id: string;
}
export interface DocumentMappingInput {
  document: DocumentEntity;
  processingStatus?: ProcessingStatus | "not_started";
}
export interface ReserveDocumentInput extends InitializeUploadInput {
  namespace: string;
}
export interface FindWritableDocumentInput extends DocumentSelection {
  write?: boolean;
}

export interface CreateOrganizationInput {
  identity: Identity;
  name: string;
}
export interface ApplicationListInput {
  identity: Identity;
  organizationId: string;
  after?: string;
}
export interface ApplicationSelectionInput extends ApplicationListInput {
  id: string;
}
export interface TransitionApplicationInput extends ApplicationSelectionInput {
  status: import("@constants/application.constants").ApplicationStatus;
  expectedRevision: number;
  reason: string;
}

export interface CreateApplicationInput extends ApplicationListInput {
  input: NewApplication;
  requestKey: string;
}

export type ApplicationRepository = ReturnType<
  typeof createApplicationRepository
>;
export type DocumentRepository = ReturnType<typeof createDocumentRepository>;
