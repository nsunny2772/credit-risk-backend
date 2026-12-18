import {
  Entity,
  Index,
  Column,
  PrimaryColumn,
  Check,
  Unique,
  ForeignKey,
} from "typeorm";

import { OrganizationEntity } from "@src/entities/organization.entity";

@Index("policy_versions_global_id_key", ["id"], { unique: true })
@Entity({ name: "policy_versions", schema: "underwriting" })
@Check(
  "policy_versions_check",
  "(((effective_to IS NULL) OR (effective_to >= effective_from)))",
)
@Check(
  "policy_versions_check1",
  "(((status <> 'approved'::text) OR ((approved_by IS NOT NULL) AND (approved_at IS NOT NULL) AND (effective_from IS NOT NULL))))",
)
@ForeignKey(() => OrganizationEntity, ["organizationId"], ["id"], {
  name: "policy_versions_organization_id_fkey",
})
@ForeignKey(
  () => PolicyVersionEntity,
  ["organizationId", "supersedesVersionId"],
  ["organizationId", "id"],
  { name: "policy_version_replacement_fk" },
)
@Check(
  "policy_version_not_self_replacement",
  "supersedes_version_id IS NULL OR supersedes_version_id<>id",
)
@Unique("policy_versions_organization_id_policy_key_version_key", [
  "organizationId",
  "policyKey",
  "version",
])
@Check(
  "policy_versions_original_sha256_check",
  "((original_sha256 ~ '^[a-f0-9]{64}$'::text))",
)
@Check(
  "policy_versions_status_check",
  "((status = ANY (ARRAY['draft'::text, 'correction_requested'::text, 'approved'::text, 'rejected'::text, 'retired'::text])))",
)
@Index("tenant_policy_filters", { synchronize: false })
export class PolicyVersionEntity {
  @PrimaryColumn({
    type: "uuid",
    name: "organization_id",
    primaryKeyConstraintName: "policy_versions_pkey",
  })
  organizationId: string;

  @PrimaryColumn({
    type: "uuid",
    primaryKeyConstraintName: "policy_versions_pkey",
  })
  id: string;

  @Column({ type: "text", name: "policy_key" })
  policyKey: string;

  @Column({ type: "text" })
  version: string;

  @Column({ type: "text", name: "product_code" })
  productCode: string;

  @Column({
    type: "text",
    name: "product_codes",
    array: true,
    default: () => "'{}'::text[]",
  })
  productCodes: string[];

  @Column({ type: "text" })
  title: string;

  @Column({ type: "text", name: "original_object_key" })
  originalObjectKey: string;

  @Column({ type: "text", name: "original_sha256" })
  originalSha256: string;

  @Column({ type: "text", default: "draft" })
  status: string;

  @Column({ type: "date", name: "effective_from", nullable: true })
  effectiveFrom: string | null;

  @Column({ type: "date", name: "effective_to", nullable: true })
  effectiveTo: string | null;

  @Column({ type: "text", name: "approved_by", nullable: true })
  approvedBy: string | null;

  @Column({ type: "timestamptz", name: "approved_at", nullable: true })
  approvedAt: Date | null;

  @Column({ type: "timestamptz", name: "retired_at", nullable: true })
  retiredAt: Date | null;

  @Column({ type: "uuid", name: "supersedes_version_id", nullable: true })
  supersedesVersionId: string | null;

  @Column({ type: "text", name: "created_by" })
  createdBy: string;

  @Column({ type: "timestamptz", name: "created_at", default: () => "now()" })
  createdAt: Date;
}
