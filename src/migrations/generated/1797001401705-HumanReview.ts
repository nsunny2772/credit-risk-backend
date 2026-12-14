import { MigrationInterface, QueryRunner } from "typeorm";

export class HumanReview1797001401705 implements MigrationInterface {
  name = "HumanReview1797001401705";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "underwriting"."review_events" ("organization_id" uuid NOT NULL, "id" uuid NOT NULL, "assessment_id" uuid NOT NULL, "revision" integer NOT NULL, "action" text NOT NULL, "state_after" text NOT NULL, "reason" text NOT NULL, "actor_subject" text NOT NULL, "request_hash" text NOT NULL, "warnings" jsonb NOT NULL, "acknowledged_limitations" boolean NOT NULL, "metric_run_id" uuid, "rule_evaluation_id" uuid, "application_revision" integer NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "review_revision" UNIQUE ("organization_id", "assessment_id", "revision"), CONSTRAINT "PK_a06f512149255ee00f2bb71d50b" PRIMARY KEY ("organization_id", "id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."borrower_extractions" ALTER COLUMN "raw_parts" SET DEFAULT '[]'::jsonb`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."review_events" ADD CONSTRAINT "FK_cf16da260e4c2ff375d9bbf57ad" FOREIGN KEY ("organization_id", "assessment_id") REFERENCES "underwriting"."assessment_runs"("organization_id","id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "underwriting"."review_events" DROP CONSTRAINT "FK_cf16da260e4c2ff375d9bbf57ad"`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."borrower_extractions" ALTER COLUMN "raw_parts" SET DEFAULT '[]'`,
    );
    await queryRunner.query(`DROP TABLE "underwriting"."review_events"`);
  }
}
