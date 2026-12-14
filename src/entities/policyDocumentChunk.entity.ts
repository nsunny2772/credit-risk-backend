import {
  Entity,
  Column,
  PrimaryColumn,
  ForeignKey,
  Unique,
  Check,
} from "typeorm";

import { PolicyChunkRunEntity } from "@src/entities/policyChunkRun.entity";
import type { ChunkType } from "@constants/chunking.constants";
import type { ChunkMetadata } from "@src/types/chunking.types";

@Entity({ name: "policy_document_chunks", schema: "underwriting" })
@ForeignKey(
  () => PolicyChunkRunEntity,
  ["organizationId", "runId"],
  ["organizationId", "id"],
)
@Unique("document_chunk_order", ["organizationId", "runId", "chunkIndex"])
@Check(
  "document_chunk_nonempty",
  "length(btrim(text))>0 AND token_count>0 AND page_start>0 AND page_end>=page_start AND chunk_index>=0",
)
@Check("document_chunk_type", "type IN ('TEXT','LIST','TABLE')")
@Unique("chunk_vector_source", ["organizationId", "id", "runId"])
export class PolicyDocumentChunkEntity {
  @PrimaryColumn({ type: "uuid", name: "organization_id" })
  organizationId: string;
  @PrimaryColumn({ type: "uuid" }) id: string;
  @Column({ type: "uuid", name: "run_id" }) runId: string;
  @Column({ type: "integer", name: "chunk_index" }) chunkIndex: number;
  @Column({ type: "text" }) type: ChunkType;
  @Column({ type: "text" }) text: string;
  @Column({ type: "text", name: "search_text" }) searchText: string;
  @Column({ type: "text", name: "content_sha256" }) contentSha256: string;
  @Column({ type: "integer", name: "token_count" }) tokenCount: number;
  @Column({ type: "integer", name: "page_start" }) pageStart: number;
  @Column({ type: "integer", name: "page_end" }) pageEnd: number;
  @Column({ type: "jsonb", name: "section_path" }) sectionPath: string[];
  @Column({ type: "text", nullable: true }) heading: string | null;
  @Column({ type: "text", name: "clause_reference", nullable: true })
  clauseReference: string | null;
  @Column({ type: "jsonb", name: "source_element_ids" })
  sourceElementIds: string[];
  @Column({ type: "jsonb", name: "source_block_ids" }) sourceBlockIds: string[];
  @Column({ type: "jsonb" }) metadata: ChunkMetadata;
  @Column({ type: "timestamptz", name: "created_at", default: () => "now()" })
  createdAt: Date;
}
