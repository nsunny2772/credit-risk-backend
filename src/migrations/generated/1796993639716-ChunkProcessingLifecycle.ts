import { MigrationInterface, QueryRunner } from "typeorm";

export class ChunkProcessingLifecycle1796993639716 implements MigrationInterface {
  name = "ChunkProcessingLifecycle1796993639716";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "underwriting"."document_processing" DROP CONSTRAINT "document_processing_status_check"`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."document_processing" ADD CONSTRAINT "document_processing_stage_check" CHECK (((status = ANY (ARRAY['UPLOADED'::text, 'QUEUED'::text, 'PROCESSING'::text, 'PROCESSED'::text, 'TEXTRACT_PROCESSING'::text, 'NORMALIZING'::text, 'VALIDATING'::text, 'PARSED'::text, 'CHUNKING'::text, 'CHUNKED'::text, 'REVIEW_REQUIRED'::text, 'FAILED'::text]))))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "underwriting"."document_processing" DROP CONSTRAINT "document_processing_stage_check"`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."document_processing" ADD CONSTRAINT "document_processing_status_check" CHECK ((status = ANY (ARRAY['UPLOADED'::text, 'QUEUED'::text, 'PROCESSING'::text, 'PROCESSED'::text, 'TEXTRACT_PROCESSING'::text, 'NORMALIZING'::text, 'VALIDATING'::text, 'PARSED'::text, 'REVIEW_REQUIRED'::text, 'FAILED'::text])))`,
    );
  }
}
