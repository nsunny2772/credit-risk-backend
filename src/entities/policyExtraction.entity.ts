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
import type { RawPart, ExtractionQuality } from "@src/types/extraction.types";

@Entity({
  name: "policy_extractions",
  schema: "underwriting",
})
@Check(
  "policy_extractions_check",
  "((((normalized_key IS NULL) AND (normalized_sha256 IS NULL) AND (normalized_bytes IS NULL) AND (quality IS NULL)) OR ((normalized_key IS NOT NULL) AND (normalized_sha256 IS NOT NULL) AND (normalized_bytes IS NOT NULL) AND (quality IS NOT NULL) AND (parser_version IS NOT NULL))))",
)
@Check(
  "policy_extractions_client_request_token_check",
  "((length(client_request_token) = 64))",
)
@Unique("policy_extractions_client_request_token_key", ["clientRequestToken"])
@Check("policy_extractions_get_calls_check", "((get_calls >= 0))")
@Check(
  "policy_extractions_normalized_bytes_check",
  "(((normalized_bytes >= 1) AND (normalized_bytes <= 33554432)))",
)
@Check(
  "policy_extractions_normalized_sha256_check",
  "((normalized_sha256 ~ '^[a-f0-9]{64}$'::text))",
)
@ForeignKey(
  () => DocumentEntity,
  ["organizationId", "documentId"],
  ["organizationId", "id"],
  { name: "policy_extractions_organization_id_document_id_fkey" },
)
@Unique("policy_extractions_organization_id_document_id_pipeline_ver_key", [
  "organizationId",
  "documentId",
  "pipelineVersion",
])
@ForeignKey(
  () => PolicyVersionEntity,
  ["organizationId", "policyVersionId"],
  ["organizationId", "id"],
  { name: "policy_extractions_organization_id_policy_version_id_fkey" },
)
@Check(
  "policy_extractions_parser_name_check",
  "((parser_name = 'AWS_TEXTRACT'::text))",
)
@Check(
  "policy_extractions_raw_bytes_check",
  "(((raw_bytes >= 0) AND (raw_bytes <= 67108864)))",
)
@Check(
  "policy_extractions_raw_parts_check",
  "((jsonb_typeof(raw_parts) = 'array'::text))",
)
@Check(
  "policy_extractions_source_sha256_check",
  "((source_sha256 ~ '^[a-f0-9]{64}$'::text))",
)
@Unique("extraction_chunk_source", [
  "organizationId",
  "id",
  "documentId",
  "policyVersionId",
])
export class PolicyExtractionEntity {
  @PrimaryColumn({
    type: "uuid",
    primaryKeyConstraintName: "policy_extractions_pkey",
    name: "organization_id",
  })
  organizationId: string;

  @PrimaryColumn({
    type: "uuid",
    primaryKeyConstraintName: "policy_extractions_pkey",
    name: "id",
  })
  id: string;

  @Column({ type: "uuid", name: "document_id" })
  documentId: string;

  @Column({ type: "uuid", name: "policy_version_id" })
  policyVersionId: string;

  @Column({ type: "text", name: "pipeline_version" })
  pipelineVersion: string;

  @Column({ type: "text", name: "parser_name", default: "AWS_TEXTRACT" })
  parserName: string;

  @Column({ type: "text", name: "parser_version", nullable: true })
  parserVersion: string | null;

  @Column({ type: "text", name: "source_sha256" })
  sourceSha256: string;

  @Column({ type: "text", name: "storage_namespace" })
  storageNamespace: string;

  @Column({ type: "text", name: "client_request_token" })
  clientRequestToken: string;

  @Column({ type: "text", name: "textract_job_id", nullable: true })
  textractJobId: string | null;

  @Column({ type: "text", name: "textract_status", default: "REQUESTED" })
  textractStatus: string;

  @Column({ type: "timestamptz", name: "requested_at", default: () => "now()" })
  requestedAt: Date;

  @Column({ type: "timestamptz", name: "started_at", nullable: true })
  startedAt: Date | null;

  @Column({ type: "timestamptz", name: "completed_at", nullable: true })
  completedAt: Date | null;

  @Column({ type: "integer", name: "get_calls", default: 0 })
  getCalls: number;

  @Column({ type: "text", name: "next_token", nullable: true })
  nextToken: string | null;

  @Column({ type: "jsonb", name: "raw_parts", default: () => "'[]'" })
  rawParts: RawPart[];

  @Column({ type: "integer", name: "raw_bytes", default: 0 })
  rawBytes: number;

  @Column({ type: "integer", name: "page_count", nullable: true })
  pageCount: number | null;

  @Column({ type: "text", name: "normalized_key", nullable: true })
  normalizedKey: string | null;

  @Column({ type: "text", name: "normalized_sha256", nullable: true })
  normalizedSha256: string | null;

  @Column({ type: "integer", name: "normalized_bytes", nullable: true })
  normalizedBytes: number | null;

  @Column({ type: "jsonb", name: "quality", nullable: true })
  quality: ExtractionQuality | null;
}
