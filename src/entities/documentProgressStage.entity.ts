import { Entity, Column, PrimaryColumn, Check, ForeignKey } from "typeorm";

import { DocumentEntity } from "@src/entities/document.entity";
import type {
  DocumentProgressStage,
  DocumentStageStatus,
} from "@constants/document-progress.constants";

@Entity({ name: "document_progress_stages", schema: "underwriting" })
@Check(
  "document_progress_stages_status_check",
  "((status = ANY (ARRAY['PENDING'::text, 'PROCESSING'::text, 'COMPLETED'::text, 'FAILED'::text, 'SKIPPED'::text, 'REVIEW_REQUIRED'::text])))",
)
@Check(
  "document_progress_stages_stage_check",
  "((stage = ANY (ARRAY['UPLOADED'::text, 'QUEUED'::text, 'TEXTRACT_SUBMITTED'::text, 'TEXTRACT_PROCESSING'::text, 'TEXTRACT_COMPLETED'::text, 'NORMALIZATION_PROCESSING'::text, 'NORMALIZATION_COMPLETED'::text, 'QUALITY_VALIDATION'::text, 'METADATA_EXTRACTION'::text, 'CHUNKING'::text, 'COMPLETED'::text])))",
)
@ForeignKey(
  () => DocumentEntity,
  ["organizationId", "documentId"],
  ["organizationId", "id"],
  { name: "document_progress_stages_document_fkey" },
)
export class DocumentProgressStageEntity {
  @PrimaryColumn({
    type: "uuid",
    name: "organization_id",
    primaryKeyConstraintName: "document_progress_stages_pkey",
  })
  organizationId: string;

  @PrimaryColumn({
    type: "uuid",
    name: "document_id",
    primaryKeyConstraintName: "document_progress_stages_pkey",
  })
  documentId: string;

  @PrimaryColumn({
    type: "text",
    primaryKeyConstraintName: "document_progress_stages_pkey",
  })
  stage: DocumentProgressStage;

  @Column({ type: "text", default: "PENDING" })
  status: DocumentStageStatus;

  @Column({ type: "text", name: "error_code", nullable: true })
  errorCode: string | null;

  @Column({ type: "timestamptz", name: "started_at", nullable: true })
  startedAt: Date | null;

  @Column({ type: "timestamptz", name: "completed_at", nullable: true })
  completedAt: Date | null;

  @Column({ type: "timestamptz", name: "updated_at", default: () => "now()" })
  updatedAt: Date;
}
