import { MigrationInterface, QueryRunner } from "typeorm";

export class PolicyChunking1796970145378 implements MigrationInterface {
  name = "PolicyChunking1796970145378";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "underwriting"."policy_chunk_runs" ("organization_id" uuid NOT NULL, "id" uuid NOT NULL, "extraction_id" uuid NOT NULL, "document_id" uuid NOT NULL, "policy_id" uuid NOT NULL, "policy_version_id" uuid NOT NULL, "pipeline_version" text NOT NULL, "chunking_version" text NOT NULL, "status" text NOT NULL DEFAULT 'PENDING', "attempt" integer NOT NULL DEFAULT '0', "attempt_token" uuid, "error_code" text, "tokenizer_version" text, "metrics" jsonb, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "chunk_run_source_version" UNIQUE ("organization_id", "extraction_id", "chunking_version"), CONSTRAINT "chunk_run_status" CHECK (status IN ('PENDING','CHUNKING','CHUNKED','FAILED')), CONSTRAINT "PK_780bd53308f587b84a7aad110d4" PRIMARY KEY ("organization_id", "id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "chunk_runs_document" ON "underwriting"."policy_chunk_runs"  ("organization_id", "document_id", "created_at") `,
    );
    await queryRunner.query(
      `CREATE TABLE "underwriting"."policy_document_chunks" ("organization_id" uuid NOT NULL, "id" uuid NOT NULL, "run_id" uuid NOT NULL, "chunk_index" integer NOT NULL, "type" text NOT NULL, "text" text NOT NULL, "search_text" text NOT NULL, "content_sha256" text NOT NULL, "token_count" integer NOT NULL, "page_start" integer NOT NULL, "page_end" integer NOT NULL, "section_path" jsonb NOT NULL, "heading" text, "clause_reference" text, "source_element_ids" jsonb NOT NULL, "source_block_ids" jsonb NOT NULL, "metadata" jsonb NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "document_chunk_order" UNIQUE ("organization_id", "run_id", "chunk_index"), CONSTRAINT "document_chunk_type" CHECK (type IN ('TEXT','LIST','TABLE')), CONSTRAINT "document_chunk_nonempty" CHECK (length(btrim(text))>0 AND token_count>0 AND page_start>0 AND page_end>=page_start AND chunk_index>=0), CONSTRAINT "PK_d547b84579ad89dbcdaeede46da" PRIMARY KEY ("organization_id", "id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_extractions" ADD CONSTRAINT "extraction_chunk_source" UNIQUE ("organization_id", "id", "document_id", "policy_version_id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_chunk_runs" ADD CONSTRAINT "FK_573604c311f576edbed2503260d" FOREIGN KEY ("organization_id", "extraction_id", "document_id", "policy_version_id") REFERENCES "underwriting"."policy_extractions"("organization_id","id","document_id","policy_version_id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_document_chunks" ADD CONSTRAINT "FK_56d9e253b169505f94421314cbf" FOREIGN KEY ("organization_id", "run_id") REFERENCES "underwriting"."policy_chunk_runs"("organization_id","id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_document_chunks" DROP CONSTRAINT "FK_56d9e253b169505f94421314cbf"`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_chunk_runs" DROP CONSTRAINT "FK_573604c311f576edbed2503260d"`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_extractions" DROP CONSTRAINT "extraction_chunk_source"`,
    );
    await queryRunner.query(
      `DROP TABLE "underwriting"."policy_document_chunks"`,
    );
    await queryRunner.query(`DROP INDEX "underwriting"."chunk_runs_document"`);
    await queryRunner.query(`DROP TABLE "underwriting"."policy_chunk_runs"`);
  }
}
