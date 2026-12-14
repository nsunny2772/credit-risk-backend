import { Entity, Column, PrimaryColumn, Unique, ForeignKey } from "typeorm";

import { PolicyChunkRunEntity } from "@src/entities/policyChunkRun.entity";

@Entity({ name: "policy_chunk_acceptances", schema: "underwriting" })
@Unique("accepted_chunk_run", ["organizationId", "chunkRunId"])
@Unique("acceptance_source", ["organizationId", "id", "chunkRunId"])
@ForeignKey(
  () => PolicyChunkRunEntity,
  ["organizationId", "chunkRunId"],
  ["organizationId", "id"],
)
export class PolicyChunkAcceptanceEntity {
  @PrimaryColumn({ type: "uuid", name: "organization_id" })
  organizationId: string;
  @PrimaryColumn({ type: "uuid" }) id: string;
  @Column({ type: "uuid", name: "chunk_run_id" }) chunkRunId: string;
  @Column({ type: "text", name: "actor_subject" }) actorSubject: string;
  @Column({ type: "text" }) reason: string;
  @Column({ type: "timestamptz", name: "created_at", default: () => "now()" })
  createdAt: Date;
}
