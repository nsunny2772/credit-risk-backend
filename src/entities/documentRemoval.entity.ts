import { Entity, Column, PrimaryColumn, ForeignKey } from "typeorm";

import { DocumentEntity } from "@src/entities/document.entity";

@Entity({ name: "document_removals", schema: "underwriting" })
@ForeignKey(
  () => DocumentEntity,
  ["organizationId", "documentId"],
  ["organizationId", "id"],
)
export class DocumentRemovalEntity {
  @PrimaryColumn({ type: "uuid", name: "organization_id" })
  organizationId: string;
  @PrimaryColumn({ type: "uuid", name: "document_id" }) documentId: string;
  @Column({ type: "text", name: "removed_by" }) removedBy: string;
  @Column({ type: "timestamptz", name: "removed_at", default: () => "now()" })
  removedAt: Date;
}
