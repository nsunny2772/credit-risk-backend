import {
  Entity,
  Column,
  PrimaryColumn,
  Check,
  Unique,
  ForeignKey,
} from "typeorm";

import { DocumentEntity } from "@src/entities/document.entity";
import { PolicyVersionEntity } from "@src/entities/policyVersion.entity";

import type {
  ProcessingStatus,
  JobErrorCategory,
} from "@constants/job.constants";

@Entity({
  name: "document_processing",
  schema: "underwriting",
})
@Check("document_processing_attempt_check", "((attempt >= 0))")
@Check(
  "document_processing_error_category_check",
  "((error_category = ANY (ARRAY['INVALID_PAYLOAD'::text, 'INVALID_DOCUMENT'::text, 'STORAGE_UNAVAILABLE'::text, 'INFRASTRUCTURE_UNAVAILABLE'::text, 'TEXTRACT_UNAVAILABLE'::text, 'TEXTRACT_PERMANENT'::text, 'EXTRACTION_STORAGE_UNAVAILABLE'::text])))",
)
@Unique("document_processing_job_id_key", ["jobId"])
@ForeignKey(
  () => DocumentEntity,
  ["organizationId", "documentId"],
  ["organizationId", "id"],
  { name: "document_processing_organization_id_document_id_fkey" },
)
@ForeignKey(
  () => PolicyVersionEntity,
  ["organizationId", "policyVersionId"],
  ["organizationId", "id"],
  { name: "document_processing_organization_id_policy_version_id_fkey" },
)
@Unique("document_processing_organization_id_policy_version_id_key", [
  "organizationId",
  "policyVersionId",
])
@Check(
  "document_processing_stage_check",
  "((status = ANY (ARRAY['UPLOADED'::text, 'QUEUED'::text, 'PROCESSING'::text, 'PROCESSED'::text, 'TEXTRACT_PROCESSING'::text, 'NORMALIZING'::text, 'VALIDATING'::text, 'PARSED'::text, 'CHUNKING'::text, 'CHUNKED'::text, 'REVIEW_REQUIRED'::text, 'FAILED'::text])))",
)
export class ProcessingEntity {
  @PrimaryColumn({
    type: "uuid",
    name: "organization_id",
    primaryKeyConstraintName: "document_processing_pkey",
  })
  organizationId: string;

  @PrimaryColumn({
    type: "uuid",
    name: "document_id",
    primaryKeyConstraintName: "document_processing_pkey",
  })
  documentId: string;

  @Column({ type: "uuid", name: "policy_id" })
  policyId: string;

  @Column({ type: "uuid", name: "policy_version_id" })
  policyVersionId: string;

  @Column({ type: "text", name: "job_id" })
  jobId: string;

  @Column({ type: "text", default: "UPLOADED" })
  status: ProcessingStatus;

  @Column({ type: "integer", default: 0 })
  attempt: number;

  @Column({ type: "uuid", name: "attempt_token", nullable: true })
  attemptToken: string | null;

  @Column({ type: "text", name: "error_category", nullable: true })
  errorCategory: JobErrorCategory | null;

  @Column({ type: "timestamptz", name: "created_at", default: () => "now()" })
  createdAt: Date;

  @Column({ type: "timestamptz", name: "updated_at", default: () => "now()" })
  updatedAt: Date;
}
