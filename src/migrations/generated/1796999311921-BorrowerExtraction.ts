import { MigrationInterface, QueryRunner } from "typeorm";

export class BorrowerExtraction1796999311921 implements MigrationInterface {
  name = "BorrowerExtraction1796999311921";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "underwriting"."borrower_extractions" ("organization_id" uuid NOT NULL, "id" uuid NOT NULL, "document_id" uuid NOT NULL, "pipeline_version" text NOT NULL, "source_sha256" text NOT NULL, "status" text NOT NULL DEFAULT 'PENDING', "attempt_token" uuid, "textract_job_id" text, "next_token" text, "get_calls" integer NOT NULL DEFAULT '0', "captured" boolean NOT NULL DEFAULT false, "raw_parts" jsonb NOT NULL DEFAULT '[]'::jsonb, "normalized" jsonb, "error_code" text, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "borrower_extraction_source" UNIQUE ("organization_id", "document_id", "pipeline_version"), CONSTRAINT "borrower_extraction_status" CHECK (status IN ('PENDING','PROCESSING','REVIEW_REQUIRED','FAILED')), CONSTRAINT "PK_5f28dd21bf5db0b8df24ad56589" PRIMARY KEY ("organization_id", "id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."borrower_extractions" ADD CONSTRAINT "FK_1bb6462820e146f1d417bb9d66c" FOREIGN KEY ("organization_id", "document_id") REFERENCES "underwriting"."documents"("organization_id","id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "underwriting"."borrower_extractions" DROP CONSTRAINT "FK_1bb6462820e146f1d417bb9d66c"`,
    );
    await queryRunner.query(`DROP TABLE "underwriting"."borrower_extractions"`);
  }
}
