import { Entity, Column, PrimaryColumn, Check } from "typeorm";

@Entity({ name: "organizations", schema: "underwriting" })
@Check(
  "organizations_name_check",
  "(((length(name) >= 1) AND (length(name) <= 200)))",
)
export class OrganizationEntity {
  @PrimaryColumn({
    type: "uuid",
    primaryKeyConstraintName: "organizations_pkey",
  })
  id: string;

  @Column({ type: "text" })
  name: string;

  @Column({ type: "text", name: "created_by" })
  createdBy: string;

  @Column({ type: "timestamptz", name: "created_at", default: () => "now()" })
  createdAt: Date;
}
