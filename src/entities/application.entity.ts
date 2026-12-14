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

import type { NewApplication } from "@models/underwriting.model";

@Entity({ name: "applications", schema: "underwriting" })
@Check(
  "applications_borrower_name_check",
  "(((length(borrower_name) >= 1) AND (length(borrower_name) <= 200)))",
)
@Check(
  "applications_borrower_type_check",
  "((borrower_type = ANY (ARRAY['individual'::text, 'sole_proprietor'::text, 'partnership'::text, 'company'::text])))",
)
@Check("applications_currency_check", "((currency = 'INR'::text))")
@Unique("applications_organization_id_created_by_request_key_key", [
  "organizationId",
  "createdBy",
  "requestKey",
])
@ForeignKey(() => OrganizationEntity, ["organizationId"], ["id"], {
  name: "applications_organization_id_fkey",
})
@Check(
  "applications_product_code_check",
  "(((length(product_code) >= 1) AND (length(product_code) <= 100)))",
)
@Check(
  "applications_purpose_check",
  "(((length(purpose) >= 1) AND (length(purpose) <= 2000)))",
)
@Check(
  "applications_requested_amount_paise_check",
  "((requested_amount_paise > 0))",
)
@Check(
  "applications_status_check",
  "((status = ANY (ARRAY['draft'::text, 'awaiting_evidence'::text, 'ready_for_review'::text, 'approved'::text, 'rejected'::text])))",
)
@Check(
  "applications_term_months_check",
  "(((term_months >= 1) AND (term_months <= 600)))",
)
@Index("applications_recent", { synchronize: false })
export class ApplicationEntity {
  @PrimaryColumn({
    type: "uuid",
    name: "organization_id",
    primaryKeyConstraintName: "applications_pkey",
  })
  organizationId: string;

  @PrimaryColumn({
    type: "uuid",
    primaryKeyConstraintName: "applications_pkey",
  })
  id: string;

  @Column({ type: "text", name: "borrower_name" })
  borrowerName: string;

  @Column({ type: "text", name: "borrower_type" })
  borrowerType: NewApplication["borrowerType"];

  @Column({ type: "text", name: "product_code" })
  productCode: string;

  @Column({ type: "bigint", name: "requested_amount_paise" })
  requestedAmountPaise: string;

  @Column({ type: "integer", name: "term_months" })
  termMonths: number;

  @Column({ type: "text" })
  purpose: string;

  @Column({ type: "text" })
  currency: "INR";

  @Column({ type: "text", default: "draft" })
  status: string;

  @Column({ type: "text", name: "created_by" })
  createdBy: string;

  @Column({ type: "timestamptz", name: "created_at", default: () => "now()" })
  createdAt: Date;

  @Column({ type: "uuid", name: "request_key" })
  requestKey: string;

  @Column({ type: "timestamptz", name: "updated_at", default: () => "now()" })
  updatedAt: Date;

  @Column({ type: "integer", default: 1 })
  revision: number;

  @Column({ type: "text", name: "request_hash" })
  requestHash: string;
}
