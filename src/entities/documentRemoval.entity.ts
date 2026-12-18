import { Entity, Column, PrimaryColumn, ForeignKey } from "typeorm";

import { DocumentEntity } from "@src/entities/document.entity";

@Entity({ name: "document_removals", schema: "underwriting" })
@ForeignKey(() => DocumentEntity, ["documentId"], ["id"], {
  name: "document_removals_document_id_fkey",
})
export class DocumentRemovalEntity {
  @PrimaryColumn({
    type: "uuid",
    name: "document_id",
    primaryKeyConstraintName: "document_removals_pkey",
  })
  documentId: string;
  @Column({ type: "text", name: "removed_by" }) removedBy: string;
  @Column({ type: "timestamptz", name: "removed_at", default: () => "now()" })
  removedAt: Date;
}
