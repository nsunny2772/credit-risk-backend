import { MigrationInterface, QueryRunner } from "typeorm";

export class UnderwritingAssessments1797000220900 implements MigrationInterface {
  name = "UnderwritingAssessments1797000220900";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "underwriting"."assessment_runs" ("organization_id" uuid NOT NULL, "id" uuid NOT NULL, "application_id" uuid NOT NULL, "application_revision" integer NOT NULL, "policy_version_id" uuid NOT NULL, "assessment_date" date NOT NULL, "metric_run_id" uuid, "requested_by" text NOT NULL, "request_hash" text NOT NULL, "model" text NOT NULL, "agents" jsonb NOT NULL, "status" text NOT NULL DEFAULT 'queued', "previous_assessment_id" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "assessment_run_status" CHECK (status IN ('queued','running','completed','partial_failure')), CONSTRAINT "PK_497f4b5adfccf0d5a17ec50f75e" PRIMARY KEY ("organization_id", "id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."borrower_extractions" ALTER COLUMN "raw_parts" SET DEFAULT '[]'::jsonb`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."assessment_runs" ADD CONSTRAINT "FK_447ec4d5699ae29112508b6507d" FOREIGN KEY ("organization_id", "policy_version_id") REFERENCES "underwriting"."policy_versions"("organization_id","id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."assessment_runs" ADD CONSTRAINT "FK_242820a439a2483195784ad568f" FOREIGN KEY ("organization_id", "application_id") REFERENCES "underwriting"."applications"("organization_id","id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "underwriting"."assessment_runs" DROP CONSTRAINT "FK_242820a439a2483195784ad568f"`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."assessment_runs" DROP CONSTRAINT "FK_447ec4d5699ae29112508b6507d"`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."borrower_extractions" ALTER COLUMN "raw_parts" SET DEFAULT '[]'`,
    );
    await queryRunner.query(`DROP TABLE "underwriting"."assessment_runs"`);
  }
}
