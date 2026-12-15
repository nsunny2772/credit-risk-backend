import { MigrationInterface, QueryRunner } from "typeorm";

export class DocumentProgress1797315612457 implements MigrationInterface {
  name = "DocumentProgress1797315612457";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "underwriting"."document_progress_stages" ("organization_id" uuid NOT NULL, "document_id" uuid NOT NULL, "stage" text NOT NULL, "status" text NOT NULL DEFAULT 'PENDING', "error_code" text, "started_at" TIMESTAMP WITH TIME ZONE, "completed_at" TIMESTAMP WITH TIME ZONE, "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "document_progress_stages_stage_check" CHECK (((stage = ANY (ARRAY['UPLOADED'::text, 'QUEUED'::text, 'TEXTRACT_SUBMITTED'::text, 'TEXTRACT_PROCESSING'::text, 'TEXTRACT_COMPLETED'::text, 'NORMALIZATION_PROCESSING'::text, 'NORMALIZATION_COMPLETED'::text, 'QUALITY_VALIDATION'::text, 'METADATA_EXTRACTION'::text, 'CHUNKING'::text, 'COMPLETED'::text])))), CONSTRAINT "document_progress_stages_status_check" CHECK (((status = ANY (ARRAY['PENDING'::text, 'PROCESSING'::text, 'COMPLETED'::text, 'FAILED'::text, 'SKIPPED'::text, 'REVIEW_REQUIRED'::text])))), CONSTRAINT "document_progress_stages_pkey" PRIMARY KEY ("organization_id", "document_id", "stage"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."document_progress_stages" ADD CONSTRAINT "document_progress_stages_document_fkey" FOREIGN KEY ("organization_id", "document_id") REFERENCES "underwriting"."documents"("organization_id","id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "underwriting"."document_progress_stages" DROP CONSTRAINT "document_progress_stages_document_fkey"`,
    );
    await queryRunner.query(
      `DROP TABLE "underwriting"."document_progress_stages"`,
    );
  }
}
