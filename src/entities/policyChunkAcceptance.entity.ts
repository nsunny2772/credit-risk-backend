import { Entity, Column, PrimaryColumn, Unique, ForeignKey } from "typeorm";

import { PolicyChunkRunEntity } from "@src/entities/policyChunkRun.entity";

@Entity({ name: "policy_chunk_acceptances", schema: "underwriting" })
@Unique("accepted_chunk_run", ["chunkRunId"])
@Unique("acceptance_source", ["id", "chunkRunId"])
@ForeignKey(() => PolicyChunkRunEntity, ["chunkRunId"], ["id"], {
  name: "policy_chunk_acceptances_chunk_run_id_fkey",
})
export class PolicyChunkAcceptanceEntity {
  @PrimaryColumn({
    type: "uuid",
    primaryKeyConstraintName: "policy_chunk_acceptances_pkey",
  })
  id: string;
  @Column({ type: "uuid", name: "chunk_run_id" }) chunkRunId: string;
  @Column({ type: "text", name: "actor_subject" }) actorSubject: string;
  @Column({ type: "text" }) reason: string;
  @Column({ type: "timestamptz", name: "created_at", default: () => "now()" })
  createdAt: Date;
}
