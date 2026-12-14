import { MigrationInterface, QueryRunner } from "typeorm";

export class AssessmentReports1797001880897 implements MigrationInterface {
  name = "AssessmentReports1797001880897";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "underwriting"."assessment_reports" ("organization_id" uuid NOT NULL, "id" uuid NOT NULL, "application_id" uuid NOT NULL, "assessment_id" uuid NOT NULL, "review_event_id" uuid NOT NULL, "version" integer NOT NULL, "snapshot" jsonb NOT NULL, "object_key" text NOT NULL, "storage_namespace" text NOT NULL, "status" text NOT NULL DEFAULT 'pending', "sha256" text, "created_by" text NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "assessment_report_version" UNIQUE ("organization_id", "assessment_id", "version"), CONSTRAINT "PK_3a2fb699fd2c978116e9c3a4e99" PRIMARY KEY ("organization_id", "id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."borrower_extractions" ALTER COLUMN "raw_parts" SET DEFAULT '[]'::jsonb`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."assessment_reports" ADD CONSTRAINT "FK_c9c7a5a50c510e4d7559893d6de" FOREIGN KEY ("organization_id", "review_event_id") REFERENCES "underwriting"."review_events"("organization_id","id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."assessment_reports" ADD CONSTRAINT "FK_3df9955d1d2de2ca88ee57cb8f0" FOREIGN KEY ("organization_id", "assessment_id") REFERENCES "underwriting"."assessment_runs"("organization_id","id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "underwriting"."assessment_reports" DROP CONSTRAINT "FK_3df9955d1d2de2ca88ee57cb8f0"`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."assessment_reports" DROP CONSTRAINT "FK_c9c7a5a50c510e4d7559893d6de"`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."borrower_extractions" ALTER COLUMN "raw_parts" SET DEFAULT '[]'`,
    );
    await queryRunner.query(`DROP TABLE "underwriting"."assessment_reports"`);
  }
}
