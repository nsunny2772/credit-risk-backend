import {
  Entity,
  Index,
  Column,
  PrimaryColumn,
  Check,
  Unique,
  ForeignKey,
} from "typeorm";

import { ApplicationEntity } from "@src/entities/application.entity";
import { OrganizationEntity } from "@src/entities/organization.entity";
import type { DocumentType, DocumentStatus } from "@models/document.model";

@Index("documents_global_id_key", ["id"], { unique: true })
@Entity({ name: "documents", schema: "underwriting" })
@Check(
  "documents_byte_size_check",
  "(((byte_size >= 1) AND (byte_size <= 20971520)))",
)
@Check(
  "documents_check",
  "(((status = 'stored'::text) = (stored_at IS NOT NULL)))",
)
@Check(
  "documents_check1",
  "((((kind = 'policy'::text) AND (application_id IS NULL) AND (document_type = 'policy'::text) AND (policy_key IS NOT NULL) AND (policy_version IS NOT NULL) AND (product_code IS NOT NULL) AND (media_type = 'application/pdf'::text)) OR ((kind = 'borrower'::text) AND (application_id IS NOT NULL) AND (policy_key IS NULL) AND (policy_version IS NULL) AND (product_code IS NULL))))",
)
@Check(
  "documents_kind_check",
  "((kind = ANY (ARRAY['policy'::text, 'borrower'::text])))",
)
@Check(
  "documents_media_type_check",
  "((media_type = ANY (ARRAY['application/pdf'::text, 'image/png'::text, 'image/jpeg'::text, 'text/csv'::text])))",
)
@Unique("documents_object_key_key", ["objectKey"])
@ForeignKey(
  () => ApplicationEntity,
  ["organizationId", "applicationId"],
  ["organizationId", "id"],
  { name: "documents_organization_id_application_id_fkey" },
)
@Unique("documents_organization_id_created_by_request_key_key", [
  "organizationId",
  "createdBy",
  "requestKey",
])
@ForeignKey(() => OrganizationEntity, ["organizationId"], ["id"], {
  name: "documents_organization_id_fkey",
})
@Check("documents_sha256_check", "((sha256 ~ '^[a-f0-9]{64}$'::text))")
@Check(
  "documents_status_check",
  "((status = ANY (ARRAY['awaiting_upload'::text, 'stored'::text])))",
)
@Index("document_duplicates", { synchronize: false })
@Index("document_listing", { synchronize: false })
export class DocumentEntity {
  @PrimaryColumn({
    type: "uuid",
    name: "organization_id",
    primaryKeyConstraintName: "documents_pkey",
  })
  organizationId: string;

  @PrimaryColumn({ type: "uuid", primaryKeyConstraintName: "documents_pkey" })
  id: string;

  @Column({ type: "text", name: "kind" })
  type: DocumentType;

  @Column({ type: "uuid", name: "application_id", nullable: true })
  applicationId: string | null;

  @Column({ type: "text", name: "document_type" })
  documentType: string;

  @Column({ type: "text" })
  title: string;

  @Column({ type: "boolean", name: "upload_first", default: false })
  uploadFirst: boolean;

  @Column({ type: "text", name: "policy_key", nullable: true })
  policyKey: string | null;

  @Column({ type: "text", name: "policy_version", nullable: true })
  policyVersion: string | null;

  @Column({ type: "text", name: "product_code", nullable: true })
  productCode: string | null;

  @Column({ type: "text", name: "file_name" })
  fileName: string;

  @Column({ type: "text", name: "media_type" })
  mediaType: string;

  @Column({ type: "integer", name: "byte_size" })
  byteSize: number;

  @Column({ type: "text" })
  sha256: string;

  @Column({ type: "text", name: "object_key" })
  objectKey: string;

  @Column({ type: "text", name: "storage_namespace" })
  storageNamespace: string;

  @Column({ type: "text", default: "awaiting_upload" })
  status: DocumentStatus;

  @Column({ type: "text", name: "created_by" })
  createdBy: string;

  @Column({ type: "timestamptz", name: "created_at", default: () => "now()" })
  createdAt: Date;

  @Column({ type: "timestamptz", name: "stored_at", nullable: true })
  storedAt: Date | null;

  @Column({ type: "uuid", name: "request_key" })
  requestKey: string;

  @Column({ type: "text", name: "request_hash" })
  requestHash: string;
}
