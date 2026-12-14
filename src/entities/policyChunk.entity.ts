import {
  Entity,
  Index,
  Column,
  PrimaryColumn,
  Check,
  ForeignKey,
} from "typeorm";

import { PolicyVersionEntity } from "@src/entities/policyVersion.entity";

@Entity({ name: "policy_chunks", schema: "underwriting" })
@Check(
  "policy_chunks_content_check",
  "(((length(content) >= 1) AND (length(content) <= 24000)))",
)
@Check(
  "policy_chunks_content_sha256_check",
  "((content_sha256 ~ '^[a-f0-9]{64}$'::text))",
)
@Check(
  "policy_chunks_embedding_model_check",
  "((embedding_model = 'BAAI/bge-m3'::text))",
)
@Check(
  "policy_chunks_embedding_revision_check",
  "((embedding_revision ~ '^[a-f0-9]{40}$'::text))",
)
@ForeignKey(
  () => PolicyVersionEntity,
  ["organizationId", "policyVersionId"],
  ["organizationId", "id"],
  { name: "policy_chunks_organization_id_policy_version_id_fkey" },
)
@Check("policy_chunks_page_number_check", "((page_number > 0))")
@Index("tenant_policy_chunks", { synchronize: false })
export class PolicyChunkEntity {
  @PrimaryColumn({
    type: "uuid",
    name: "organization_id",
    primaryKeyConstraintName: "policy_chunks_pkey",
  })
  organizationId: string;

  @PrimaryColumn({
    type: "uuid",
    primaryKeyConstraintName: "policy_chunks_pkey",
  })
  id: string;

  @Column({ type: "uuid", name: "policy_version_id" })
  policyVersionId: string;

  @Column({ type: "integer", name: "page_number" })
  pageNumber: number;

  @Column({ type: "text", name: "clause_ref" })
  clauseRef: string;

  @Column({ type: "text" })
  content: string;

  @Column({ type: "text", name: "content_sha256" })
  contentSha256: string;

  @Column({ type: "vector", length: 1024 })
  embedding: number[];

  @Column({ type: "text", name: "embedding_model" })
  embeddingModel: string;

  @Column({ type: "text", name: "embedding_revision" })
  embeddingRevision: string;
}
