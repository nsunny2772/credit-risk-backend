import {
  Entity,
  Column,
  PrimaryColumn,
  ForeignKey,
  Unique,
  Check,
} from "typeorm";

import { DocumentEntity } from "@src/entities/document.entity";
import { BorrowerExtractionStatus } from "@constants/borrower-extraction.constants";
import type { RawPart } from "@src/types/extraction.types";

@Entity({ name: "borrower_extractions", schema: "underwriting" })
@ForeignKey(
  () => DocumentEntity,
  ["organizationId", "documentId"],
  ["organizationId", "id"],
)
@Unique("borrower_extraction_source", [
  "organizationId",
  "documentId",
  "pipelineVersion",
])
@Check(
  "borrower_extraction_status",
  "status IN ('PENDING','PROCESSING','REVIEW_REQUIRED','FAILED')",
)
export class BorrowerExtractionEntity {
  @PrimaryColumn({ type: "uuid", name: "organization_id" })
  organizationId: string;
  @PrimaryColumn({ type: "uuid" }) id: string;
  @Column({ type: "uuid", name: "document_id" }) documentId: string;
  @Column({ type: "text", name: "pipeline_version" }) pipelineVersion: string;
  @Column({ type: "text", name: "source_sha256" }) sourceSha256: string;
  @Column({ type: "text", default: BorrowerExtractionStatus.PENDING })
  status: BorrowerExtractionStatus;
  @Column({ type: "uuid", name: "attempt_token", nullable: true })
  attemptToken: string | null;
  @Column({ type: "text", name: "textract_job_id", nullable: true })
  textractJobId: string | null;
  @Column({ type: "text", name: "next_token", nullable: true }) nextToken:
    string | null;
  @Column({ type: "integer", name: "get_calls", default: 0 }) getCalls: number;
  @Column({ type: "boolean", default: false }) captured: boolean;
  @Column({ type: "jsonb", name: "raw_parts", default: () => "'[]'::jsonb" })
  rawParts: RawPart[];
  @Column({ type: "jsonb", nullable: true }) normalized: RawPart | null;
  @Column({ type: "text", name: "error_code", nullable: true }) errorCode:
    string | null;
  @Column({ type: "timestamptz", name: "created_at", default: () => "now()" })
  createdAt: Date;
  @Column({ type: "timestamptz", name: "updated_at", default: () => "now()" })
  updatedAt: Date;
}
