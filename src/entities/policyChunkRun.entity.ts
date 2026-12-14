import {
  Entity,
  Column,
  PrimaryColumn,
  Unique,
  ForeignKey,
  Check,
  Index,
} from "typeorm";

import { PolicyExtractionEntity } from "@src/entities/policyExtraction.entity";
import { ChunkRunStatus } from "@constants/chunking.constants";
import type { ChunkMetrics } from "@src/types/chunking.types";

@Entity({ name: "policy_chunk_runs", schema: "underwriting" })
@Unique("chunk_run_source_version", [
  "organizationId",
  "extractionId",
  "chunkingVersion",
])
@ForeignKey(
  () => PolicyExtractionEntity,
  ["organizationId", "extractionId", "documentId", "policyVersionId"],
  ["organizationId", "id", "documentId", "policyVersionId"],
)
@Check(
  "chunk_run_status",
  "status IN ('PENDING','CHUNKING','CHUNKED','FAILED')",
)
@Index("chunk_runs_document", ["organizationId", "documentId", "createdAt"])
export class PolicyChunkRunEntity {
  @PrimaryColumn({ type: "uuid", name: "organization_id" })
  organizationId: string;
  @PrimaryColumn({ type: "uuid" }) id: string;
  @Column({ type: "uuid", name: "extraction_id" }) extractionId: string;
  @Column({ type: "uuid", name: "document_id" }) documentId: string;
  @Column({ type: "uuid", name: "policy_id" }) policyId: string;
  @Column({ type: "uuid", name: "policy_version_id" }) policyVersionId: string;
  @Column({ type: "text", name: "pipeline_version" }) pipelineVersion: string;
  @Column({ type: "text", name: "chunking_version" }) chunkingVersion: string;
  @Column({ type: "text", default: ChunkRunStatus.PENDING })
  status: ChunkRunStatus;
  @Column({ type: "integer", default: 0 }) attempt: number;
  @Column({ type: "uuid", name: "attempt_token", nullable: true })
  attemptToken: string | null;
  @Column({ type: "text", name: "error_code", nullable: true }) errorCode:
    string | null;
  @Column({ type: "text", name: "tokenizer_version", nullable: true })
  tokenizerVersion: string | null;
  @Column({ type: "jsonb", nullable: true }) metrics: ChunkMetrics | null;
  @Column({ type: "timestamptz", name: "created_at", default: () => "now()" })
  createdAt: Date;
  @Column({ type: "timestamptz", name: "updated_at", default: () => "now()" })
  updatedAt: Date;
}
