import { Entity, Column, PrimaryColumn, Check, ForeignKey } from "typeorm";

import { OrganizationEntity } from "@src/entities/organization.entity";

import type { OrganizationRole } from "@models/underwriting.model";

@Entity({ name: "memberships", schema: "underwriting" })
@ForeignKey(() => OrganizationEntity, ["organizationId"], ["id"], {
  name: "memberships_organization_id_fkey",
})
@Check(
  "memberships_role_check",
  "((role = ANY (ARRAY['owner'::text, 'admin'::text, 'analyst'::text, 'reviewer'::text, 'viewer'::text])))",
)
export class MembershipEntity {
  @PrimaryColumn({
    type: "uuid",
    name: "organization_id",
    primaryKeyConstraintName: "memberships_pkey",
  })
  organizationId: string;

  @PrimaryColumn({ type: "text", primaryKeyConstraintName: "memberships_pkey" })
  subject: string;

  @Column({ type: "text" })
  role: OrganizationRole;

  @Column({ type: "boolean", default: true })
  active: boolean;
}
