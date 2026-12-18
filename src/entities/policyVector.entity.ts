import {
  Entity,
  Column,
  PrimaryColumn,
  Unique,
  ForeignKey,
  Check,
} from "typeorm";

import { PolicyEmbeddingRunEntity } from "@src/entities/policyEmbeddingRun.entity";
import { PolicyDocumentChunkEntity } from "@src/entities/policyDocumentChunk.entity";

@Entity({ name: "policy_vectors", schema: "underwriting" })
@Unique("embedding_chunk_unique", ["embeddingRunId", "chunkId"])
@ForeignKey(
  () => PolicyEmbeddingRunEntity,
  ["embeddingRunId", "chunkRunId", "dimensions"],
  ["id", "chunkRunId", "dimensions"],
  { name: "policy_vectors_embedding_source_fkey" },
)
@ForeignKey(
  () => PolicyDocumentChunkEntity,
  ["chunkId", "chunkRunId"],
  ["id", "runId"],
  { name: "policy_vectors_chunk_source_fkey" },
)
@Check("embedding_vector_dimensions", "vector_dims(embedding)=dimensions")
export class PolicyVectorEntity {
  @PrimaryColumn({
    type: "uuid",
    primaryKeyConstraintName: "policy_vectors_pkey",
  })
  id: string;
  @Column({ type: "uuid", name: "embedding_run_id" }) embeddingRunId: string;
  @Column({ type: "uuid", name: "chunk_id" }) chunkId: string;
  @Column({ type: "uuid", name: "chunk_run_id" }) chunkRunId: string;
  @Column({ type: "integer" }) dimensions: number;
  @Column({ type: "vector" }) embedding: number[];
  @Column({ type: "text", name: "input_sha256" }) inputSha256: string;
  @Column({ type: "timestamptz", name: "created_at", default: () => "now()" })
  createdAt: Date;
}
