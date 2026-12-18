import {
  Entity,
  Column,
  PrimaryColumn,
  Unique,
  ForeignKey,
  Check,
} from "typeorm";

import { PolicyChunkAcceptanceEntity } from "@src/entities/policyChunkAcceptance.entity";

@Entity({ name: "policy_embedding_runs", schema: "underwriting" })
@Unique("embedding_profile_source", ["chunkRunId", "profile"])
@Unique("embedding_vector_source", ["id", "chunkRunId", "dimensions"])
@ForeignKey(
  () => PolicyChunkAcceptanceEntity,
  ["acceptanceId", "chunkRunId"],
  ["id", "chunkRunId"],
  { name: "policy_embedding_runs_acceptance_source_fkey" },
)
@Check(
  "embedding_run_status",
  "status IN ('PENDING','EMBEDDING','EMBEDDED','FAILED')",
)
@Check("embedding_run_dimensions", "dimensions BETWEEN 1 AND 4096")
export class PolicyEmbeddingRunEntity {
  @PrimaryColumn({
    type: "uuid",
    primaryKeyConstraintName: "policy_embedding_runs_pkey",
  })
  id: string;
  @Column({ type: "uuid", name: "chunk_run_id" }) chunkRunId: string;
  @Column({ type: "uuid", name: "acceptance_id" }) acceptanceId: string;
  @Column({ type: "text" }) profile: string;
  @Column({ type: "text" }) provider: string;
  @Column({ type: "text" }) model: string;
  @Column({ type: "text", name: "model_version" }) modelVersion: string;
  @Column({ type: "integer" }) dimensions: number;
  @Column({ type: "text", default: "PENDING" }) status: string;
  @Column({ type: "uuid", name: "attempt_token", nullable: true })
  attemptToken: string | null;
  @Column({ type: "text", name: "error_code", nullable: true }) errorCode:
    string | null;
  @Column({ type: "timestamptz", name: "created_at", default: () => "now()" })
  createdAt: Date;
  @Column({ type: "timestamptz", name: "updated_at", default: () => "now()" })
  updatedAt: Date;
}
