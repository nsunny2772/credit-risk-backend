import { Entity, Index, Column, PrimaryColumn, ForeignKey } from "typeorm";

import { OrganizationEntity } from "@src/entities/organization.entity";

@Entity({ name: "audit_events", schema: "underwriting" })
@ForeignKey(() => OrganizationEntity, ["organizationId"], ["id"], {
  name: "audit_events_organization_id_fkey",
})
@Index("audit_recent", { synchronize: false })
export class AuditEntity {
  @PrimaryColumn({
    type: "uuid",
    name: "organization_id",
    primaryKeyConstraintName: "audit_events_pkey",
  })
  organizationId: string;

  @PrimaryColumn({
    type: "uuid",
    primaryKeyConstraintName: "audit_events_pkey",
  })
  id: string;

  @Column({ type: "text", name: "actor_subject" })
  actorSubject: string;

  @Column({ type: "text" })
  action: string;

  @Column({ type: "uuid", name: "resource_id" })
  resourceId: string;

  @Column({ type: "jsonb" })
  details: object;

  @Column({ type: "timestamptz", name: "recorded_at", default: () => "now()" })
  recordedAt: Date;
}
