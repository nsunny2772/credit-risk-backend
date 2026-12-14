import { MigrationInterface, QueryRunner } from "typeorm";

export class PolicyMetadataOnboarding1797243007009 implements MigrationInterface {
  name = "PolicyMetadataOnboarding1797243007009";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "underwriting"."policy_metadata" ("organization_id" uuid NOT NULL, "id" uuid NOT NULL, "document_id" uuid NOT NULL, "policy_version_id" uuid NOT NULL, "extraction_id" uuid NOT NULL, "metadata_version" text NOT NULL, "source_sha256" text NOT NULL, "status" text NOT NULL DEFAULT 'PENDING', "extracted" jsonb, "values" jsonb, "issues" jsonb NOT NULL DEFAULT '[]', "llm_attempted" boolean NOT NULL DEFAULT false, "extraction_confirmed" boolean NOT NULL DEFAULT false, "revision" integer NOT NULL DEFAULT '0', "attempt_token" uuid, "error_code" text, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "policy_metadata_source" UNIQUE ("organization_id", "document_id", "metadata_version"), CONSTRAINT "policy_metadata_revision" CHECK (revision >= 0), CONSTRAINT "policy_metadata_sha256" CHECK (source_sha256 ~ '^[a-f0-9]{64}$'), CONSTRAINT "policy_metadata_status" CHECK (status IN ('PENDING','PROCESSING','REVIEW_REQUIRED','READY','FAILED')), CONSTRAINT "PK_4dbf8388c3a1ab148a2c192415c" PRIMARY KEY ("organization_id", "id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."documents" ADD "upload_first" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_metadata" ADD CONSTRAINT "FK_2f9c1fa8999a7fa583b53d3899c" FOREIGN KEY ("organization_id", "extraction_id", "document_id", "policy_version_id") REFERENCES "underwriting"."policy_extractions"("organization_id","id","document_id","policy_version_id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_metadata" DROP CONSTRAINT "FK_2f9c1fa8999a7fa583b53d3899c"`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."documents" DROP COLUMN "upload_first"`,
    );
    await queryRunner.query(`DROP TABLE "underwriting"."policy_metadata"`);
  }
}
