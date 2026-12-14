import { MigrationInterface, QueryRunner } from "typeorm";

export class InitialUnderwriting1796843451404 implements MigrationInterface {
  name = "InitialUnderwriting1796843451404";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "underwriting"."organizations" ("id" uuid NOT NULL, "name" text NOT NULL, "created_by" text NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "organizations_name_check" CHECK ((((length(name) >= 1) AND (length(name) <= 200)))), CONSTRAINT "organizations_pkey" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "underwriting"."applications" ("organization_id" uuid NOT NULL, "id" uuid NOT NULL, "borrower_name" text NOT NULL, "borrower_type" text NOT NULL, "product_code" text NOT NULL, "requested_amount_paise" bigint NOT NULL, "term_months" integer NOT NULL, "purpose" text NOT NULL, "currency" text NOT NULL, "status" text NOT NULL DEFAULT 'draft', "created_by" text NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "request_key" uuid NOT NULL, "request_hash" text NOT NULL, CONSTRAINT "applications_organization_id_created_by_request_key_key" UNIQUE ("organization_id", "created_by", "request_key"), CONSTRAINT "applications_term_months_check" CHECK ((((term_months >= 1) AND (term_months <= 600)))), CONSTRAINT "applications_status_check" CHECK (((status = ANY (ARRAY['draft'::text, 'awaiting_evidence'::text, 'ready_for_review'::text, 'approved'::text, 'rejected'::text])))), CONSTRAINT "applications_requested_amount_paise_check" CHECK (((requested_amount_paise > 0))), CONSTRAINT "applications_purpose_check" CHECK ((((length(purpose) >= 1) AND (length(purpose) <= 2000)))), CONSTRAINT "applications_product_code_check" CHECK ((((length(product_code) >= 1) AND (length(product_code) <= 100)))), CONSTRAINT "applications_currency_check" CHECK (((currency = 'INR'::text))), CONSTRAINT "applications_borrower_type_check" CHECK (((borrower_type = ANY (ARRAY['individual'::text, 'sole_proprietor'::text, 'partnership'::text, 'company'::text])))), CONSTRAINT "applications_borrower_name_check" CHECK ((((length(borrower_name) >= 1) AND (length(borrower_name) <= 200)))), CONSTRAINT "applications_pkey" PRIMARY KEY ("organization_id", "id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "underwriting"."documents" ("organization_id" uuid NOT NULL, "id" uuid NOT NULL, "kind" text NOT NULL, "application_id" uuid, "document_type" text NOT NULL, "title" text NOT NULL, "policy_key" text, "policy_version" text, "product_code" text, "file_name" text NOT NULL, "media_type" text NOT NULL, "byte_size" integer NOT NULL, "sha256" text NOT NULL, "object_key" text NOT NULL, "storage_namespace" text NOT NULL, "status" text NOT NULL DEFAULT 'awaiting_upload', "created_by" text NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "stored_at" TIMESTAMP WITH TIME ZONE, "request_key" uuid NOT NULL, "request_hash" text NOT NULL, CONSTRAINT "documents_organization_id_created_by_request_key_key" UNIQUE ("organization_id", "created_by", "request_key"), CONSTRAINT "documents_object_key_key" UNIQUE ("object_key"), CONSTRAINT "documents_status_check" CHECK (((status = ANY (ARRAY['awaiting_upload'::text, 'stored'::text])))), CONSTRAINT "documents_sha256_check" CHECK (((sha256 ~ '^[a-f0-9]{64}$'::text))), CONSTRAINT "documents_media_type_check" CHECK (((media_type = ANY (ARRAY['application/pdf'::text, 'image/png'::text, 'image/jpeg'::text, 'text/csv'::text])))), CONSTRAINT "documents_kind_check" CHECK (((kind = ANY (ARRAY['policy'::text, 'borrower'::text])))), CONSTRAINT "documents_check1" CHECK (((((kind = 'policy'::text) AND (application_id IS NULL) AND (document_type = 'policy'::text) AND (policy_key IS NOT NULL) AND (policy_version IS NOT NULL) AND (product_code IS NOT NULL) AND (media_type = 'application/pdf'::text)) OR ((kind = 'borrower'::text) AND (application_id IS NOT NULL) AND (policy_key IS NULL) AND (policy_version IS NULL) AND (product_code IS NULL))))), CONSTRAINT "documents_check" CHECK ((((status = 'stored'::text) = (stored_at IS NOT NULL)))), CONSTRAINT "documents_byte_size_check" CHECK ((((byte_size >= 1) AND (byte_size <= 20971520)))), CONSTRAINT "documents_pkey" PRIMARY KEY ("organization_id", "id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "underwriting"."policy_versions" ("organization_id" uuid NOT NULL, "id" uuid NOT NULL, "policy_key" text NOT NULL, "version" text NOT NULL, "product_code" text NOT NULL, "title" text NOT NULL, "original_object_key" text NOT NULL, "original_sha256" text NOT NULL, "status" text NOT NULL DEFAULT 'draft', "effective_from" date, "effective_to" date, "approved_by" text, "approved_at" TIMESTAMP WITH TIME ZONE, "created_by" text NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "policy_versions_organization_id_policy_key_version_key" UNIQUE ("organization_id", "policy_key", "version"), CONSTRAINT "policy_versions_status_check" CHECK (((status = ANY (ARRAY['draft'::text, 'approved'::text, 'retired'::text])))), CONSTRAINT "policy_versions_original_sha256_check" CHECK (((original_sha256 ~ '^[a-f0-9]{64}$'::text))), CONSTRAINT "policy_versions_check1" CHECK ((((status <> 'approved'::text) OR ((approved_by IS NOT NULL) AND (approved_at IS NOT NULL) AND (effective_from IS NOT NULL))))), CONSTRAINT "policy_versions_check" CHECK ((((effective_to IS NULL) OR (effective_to >= effective_from)))), CONSTRAINT "policy_versions_pkey" PRIMARY KEY ("organization_id", "id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "underwriting"."policy_extractions" ("organization_id" uuid NOT NULL, "id" uuid NOT NULL, "document_id" uuid NOT NULL, "policy_version_id" uuid NOT NULL, "pipeline_version" text NOT NULL, "parser_name" text NOT NULL DEFAULT 'AWS_TEXTRACT', "parser_version" text, "source_sha256" text NOT NULL, "storage_namespace" text NOT NULL, "client_request_token" text NOT NULL, "textract_job_id" text, "textract_status" text NOT NULL DEFAULT 'REQUESTED', "requested_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "started_at" TIMESTAMP WITH TIME ZONE, "completed_at" TIMESTAMP WITH TIME ZONE, "get_calls" integer NOT NULL DEFAULT '0', "next_token" text, "raw_parts" jsonb NOT NULL DEFAULT '[]', "raw_bytes" integer NOT NULL DEFAULT '0', "page_count" integer, "normalized_key" text, "normalized_sha256" text, "normalized_bytes" integer, "quality" jsonb, CONSTRAINT "policy_extractions_organization_id_document_id_pipeline_ver_key" UNIQUE ("organization_id", "document_id", "pipeline_version"), CONSTRAINT "policy_extractions_client_request_token_key" UNIQUE ("client_request_token"), CONSTRAINT "policy_extractions_source_sha256_check" CHECK (((source_sha256 ~ '^[a-f0-9]{64}$'::text))), CONSTRAINT "policy_extractions_raw_parts_check" CHECK (((jsonb_typeof(raw_parts) = 'array'::text))), CONSTRAINT "policy_extractions_raw_bytes_check" CHECK ((((raw_bytes >= 0) AND (raw_bytes <= 67108864)))), CONSTRAINT "policy_extractions_parser_name_check" CHECK (((parser_name = 'AWS_TEXTRACT'::text))), CONSTRAINT "policy_extractions_normalized_sha256_check" CHECK (((normalized_sha256 ~ '^[a-f0-9]{64}$'::text))), CONSTRAINT "policy_extractions_normalized_bytes_check" CHECK ((((normalized_bytes >= 1) AND (normalized_bytes <= 33554432)))), CONSTRAINT "policy_extractions_get_calls_check" CHECK (((get_calls >= 0))), CONSTRAINT "policy_extractions_client_request_token_check" CHECK (((length(client_request_token) = 64))), CONSTRAINT "policy_extractions_check" CHECK (((((normalized_key IS NULL) AND (normalized_sha256 IS NULL) AND (normalized_bytes IS NULL) AND (quality IS NULL)) OR ((normalized_key IS NOT NULL) AND (normalized_sha256 IS NOT NULL) AND (normalized_bytes IS NOT NULL) AND (quality IS NOT NULL) AND (parser_version IS NOT NULL))))), CONSTRAINT "policy_extractions_pkey" PRIMARY KEY ("organization_id", "id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "underwriting"."memberships" ("organization_id" uuid NOT NULL, "subject" text NOT NULL, "role" text NOT NULL, "active" boolean NOT NULL DEFAULT true, CONSTRAINT "memberships_role_check" CHECK (((role = ANY (ARRAY['owner'::text, 'admin'::text, 'analyst'::text, 'reviewer'::text, 'viewer'::text])))), CONSTRAINT "memberships_pkey" PRIMARY KEY ("organization_id", "subject"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "underwriting"."document_processing" ("organization_id" uuid NOT NULL, "document_id" uuid NOT NULL, "policy_id" uuid NOT NULL, "policy_version_id" uuid NOT NULL, "job_id" text NOT NULL, "status" text NOT NULL DEFAULT 'UPLOADED', "attempt" integer NOT NULL DEFAULT '0', "attempt_token" uuid, "error_category" text, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "document_processing_organization_id_policy_version_id_key" UNIQUE ("organization_id", "policy_version_id"), CONSTRAINT "document_processing_job_id_key" UNIQUE ("job_id"), CONSTRAINT "document_processing_status_check" CHECK (((status = ANY (ARRAY['UPLOADED'::text, 'QUEUED'::text, 'PROCESSING'::text, 'PROCESSED'::text, 'TEXTRACT_PROCESSING'::text, 'NORMALIZING'::text, 'VALIDATING'::text, 'PARSED'::text, 'REVIEW_REQUIRED'::text, 'FAILED'::text])))), CONSTRAINT "document_processing_error_category_check" CHECK (((error_category = ANY (ARRAY['INVALID_PAYLOAD'::text, 'INVALID_DOCUMENT'::text, 'STORAGE_UNAVAILABLE'::text, 'INFRASTRUCTURE_UNAVAILABLE'::text, 'TEXTRACT_UNAVAILABLE'::text, 'TEXTRACT_PERMANENT'::text, 'EXTRACTION_STORAGE_UNAVAILABLE'::text])))), CONSTRAINT "document_processing_attempt_check" CHECK (((attempt >= 0))), CONSTRAINT "document_processing_pkey" PRIMARY KEY ("organization_id", "document_id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "underwriting"."audit_events" ("organization_id" uuid NOT NULL, "id" uuid NOT NULL, "actor_subject" text NOT NULL, "action" text NOT NULL, "resource_id" uuid NOT NULL, "details" jsonb NOT NULL, "recorded_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "audit_events_pkey" PRIMARY KEY ("organization_id", "id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "underwriting"."policy_chunks" ("organization_id" uuid NOT NULL, "id" uuid NOT NULL, "policy_version_id" uuid NOT NULL, "page_number" integer NOT NULL, "clause_ref" text NOT NULL, "content" text NOT NULL, "content_sha256" text NOT NULL, "embedding" vector(1024) NOT NULL, "embedding_model" text NOT NULL, "embedding_revision" text NOT NULL, CONSTRAINT "policy_chunks_page_number_check" CHECK (((page_number > 0))), CONSTRAINT "policy_chunks_embedding_revision_check" CHECK (((embedding_revision ~ '^[a-f0-9]{40}$'::text))), CONSTRAINT "policy_chunks_embedding_model_check" CHECK (((embedding_model = 'BAAI/bge-m3'::text))), CONSTRAINT "policy_chunks_content_sha256_check" CHECK (((content_sha256 ~ '^[a-f0-9]{64}$'::text))), CONSTRAINT "policy_chunks_content_check" CHECK ((((length(content) >= 1) AND (length(content) <= 24000)))), CONSTRAINT "policy_chunks_pkey" PRIMARY KEY ("organization_id", "id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."applications" ADD CONSTRAINT "applications_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "underwriting"."organizations"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."documents" ADD CONSTRAINT "documents_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "underwriting"."organizations"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."documents" ADD CONSTRAINT "documents_organization_id_application_id_fkey" FOREIGN KEY ("organization_id", "application_id") REFERENCES "underwriting"."applications"("organization_id","id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_versions" ADD CONSTRAINT "policy_versions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "underwriting"."organizations"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_extractions" ADD CONSTRAINT "policy_extractions_organization_id_policy_version_id_fkey" FOREIGN KEY ("organization_id", "policy_version_id") REFERENCES "underwriting"."policy_versions"("organization_id","id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_extractions" ADD CONSTRAINT "policy_extractions_organization_id_document_id_fkey" FOREIGN KEY ("organization_id", "document_id") REFERENCES "underwriting"."documents"("organization_id","id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."memberships" ADD CONSTRAINT "memberships_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "underwriting"."organizations"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."document_processing" ADD CONSTRAINT "document_processing_organization_id_policy_version_id_fkey" FOREIGN KEY ("organization_id", "policy_version_id") REFERENCES "underwriting"."policy_versions"("organization_id","id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."document_processing" ADD CONSTRAINT "document_processing_organization_id_document_id_fkey" FOREIGN KEY ("organization_id", "document_id") REFERENCES "underwriting"."documents"("organization_id","id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."audit_events" ADD CONSTRAINT "audit_events_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "underwriting"."organizations"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_chunks" ADD CONSTRAINT "policy_chunks_organization_id_policy_version_id_fkey" FOREIGN KEY ("organization_id", "policy_version_id") REFERENCES "underwriting"."policy_versions"("organization_id","id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_chunks" DROP CONSTRAINT "policy_chunks_organization_id_policy_version_id_fkey"`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."audit_events" DROP CONSTRAINT "audit_events_organization_id_fkey"`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."document_processing" DROP CONSTRAINT "document_processing_organization_id_document_id_fkey"`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."document_processing" DROP CONSTRAINT "document_processing_organization_id_policy_version_id_fkey"`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."memberships" DROP CONSTRAINT "memberships_organization_id_fkey"`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_extractions" DROP CONSTRAINT "policy_extractions_organization_id_document_id_fkey"`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_extractions" DROP CONSTRAINT "policy_extractions_organization_id_policy_version_id_fkey"`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_versions" DROP CONSTRAINT "policy_versions_organization_id_fkey"`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."documents" DROP CONSTRAINT "documents_organization_id_application_id_fkey"`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."documents" DROP CONSTRAINT "documents_organization_id_fkey"`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."applications" DROP CONSTRAINT "applications_organization_id_fkey"`,
    );
    await queryRunner.query(`DROP TABLE "underwriting"."policy_chunks"`);
    await queryRunner.query(`DROP TABLE "underwriting"."audit_events"`);
    await queryRunner.query(`DROP TABLE "underwriting"."document_processing"`);
    await queryRunner.query(`DROP TABLE "underwriting"."memberships"`);
    await queryRunner.query(`DROP TABLE "underwriting"."policy_extractions"`);
    await queryRunner.query(`DROP TABLE "underwriting"."policy_versions"`);
    await queryRunner.query(`DROP TABLE "underwriting"."documents"`);
    await queryRunner.query(`DROP TABLE "underwriting"."applications"`);
    await queryRunner.query(`DROP TABLE "underwriting"."organizations"`);
  }
}
