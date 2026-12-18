import {
  Entity,
  Column,
  PrimaryColumn,
  ForeignKey,
  Unique,
  Check,
} from "typeorm";

import { PolicyExtractionEntity } from "@src/entities/policyExtraction.entity";
import { MetadataStatus } from "@constants/policy-metadata.constants";
import type {
  MetadataResult,
  MetadataValues,
} from "@src/types/policy-metadata.types";

@Entity({ name: "policy_metadata", schema: "underwriting" })
@ForeignKey(
  () => PolicyExtractionEntity,
  ["extractionId", "documentId", "policyVersionId"],
  ["id", "documentId", "policyVersionId"],
  { name: "policy_metadata_extraction_source_fkey" },
)
@Unique("policy_metadata_source", ["documentId", "metadataVersion"])
@Check(
  "policy_metadata_status",
  "status IN ('PENDING','PROCESSING','REVIEW_REQUIRED','READY','FAILED')",
)
@Check("policy_metadata_sha256", "source_sha256 ~ '^[a-f0-9]{64}$'")
@Check("policy_metadata_revision", "revision >= 0")
export class PolicyMetadataEntity {
  @PrimaryColumn({
    type: "uuid",
    primaryKeyConstraintName: "policy_metadata_pkey",
  })
  id: string;
  @Column({ type: "uuid", name: "document_id" }) documentId: string;
  @Column({ type: "uuid", name: "policy_version_id" }) policyVersionId: string;
  @Column({ type: "uuid", name: "extraction_id" }) extractionId: string;
  @Column({ type: "text", name: "metadata_version" }) metadataVersion: string;
  @Column({ type: "text", name: "source_sha256" }) sourceSha256: string;
  @Column({ type: "text", default: MetadataStatus.PENDING })
  status: MetadataStatus;
  @Column({ type: "jsonb", nullable: true }) extracted: MetadataResult | null;
  @Column({ type: "jsonb", nullable: true }) values: MetadataValues | null;
  @Column({ type: "jsonb", default: () => "'[]'" }) issues: string[];
  @Column({ type: "boolean", name: "llm_attempted", default: false })
  llmAttempted: boolean;
  @Column({ type: "boolean", name: "extraction_confirmed", default: false })
  extractionConfirmed: boolean;
  @Column({ type: "integer", default: 0 }) revision: number;
  @Column({ type: "uuid", name: "attempt_token", nullable: true })
  attemptToken: string | null;
  @Column({ type: "text", name: "error_code", nullable: true }) errorCode:
    string | null;
  @Column({ type: "timestamptz", name: "created_at", default: () => "now()" })
  createdAt: Date;
  @Column({ type: "timestamptz", name: "updated_at", default: () => "now()" })
  updatedAt: Date;
}
