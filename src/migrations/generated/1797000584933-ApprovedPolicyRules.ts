import { MigrationInterface, QueryRunner } from "typeorm";

export class ApprovedPolicyRules1797000584933 implements MigrationInterface {
  name = "ApprovedPolicyRules1797000584933";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "underwriting"."policy_rule_sets" ("organization_id" uuid NOT NULL, "id" uuid NOT NULL, "policy_version_id" uuid NOT NULL, "version" text NOT NULL, "definition" jsonb NOT NULL, "sources" jsonb NOT NULL, "status" text NOT NULL DEFAULT 'candidate', "created_by" text NOT NULL, "request_hash" text NOT NULL, "reviewed_by" text, "reviewed_at" TIMESTAMP WITH TIME ZONE, "activated_by" text, "activated_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "rule_set_version" UNIQUE ("organization_id", "policy_version_id", "version"), CONSTRAINT "rule_set_status" CHECK (status IN ('candidate','reviewed','active','retired')), CONSTRAINT "PK_b2e47ad65cf7c422c680e824ba9" PRIMARY KEY ("organization_id", "id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "underwriting"."policy_rule_evaluations" ("organization_id" uuid NOT NULL, "id" uuid NOT NULL, "assessment_id" uuid NOT NULL, "rule_set_id" uuid, "metric_run_id" uuid, "result" jsonb, "created_by" text NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_382d8c1e42ef4f1f99623c9ab9f" PRIMARY KEY ("organization_id", "id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."borrower_extractions" ALTER COLUMN "raw_parts" SET DEFAULT '[]'::jsonb`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_rule_sets" ADD CONSTRAINT "FK_922211759c536d1355e072d380b" FOREIGN KEY ("organization_id", "policy_version_id") REFERENCES "underwriting"."policy_versions"("organization_id","id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_rule_evaluations" ADD CONSTRAINT "FK_30a494f9d9d71e8106a2dac6674" FOREIGN KEY ("organization_id", "rule_set_id") REFERENCES "underwriting"."policy_rule_sets"("organization_id","id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_rule_evaluations" ADD CONSTRAINT "FK_364547faf7ba93c6170008cf301" FOREIGN KEY ("organization_id", "assessment_id") REFERENCES "underwriting"."assessment_runs"("organization_id","id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_rule_evaluations" DROP CONSTRAINT "FK_364547faf7ba93c6170008cf301"`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_rule_evaluations" DROP CONSTRAINT "FK_30a494f9d9d71e8106a2dac6674"`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_rule_sets" DROP CONSTRAINT "FK_922211759c536d1355e072d380b"`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."borrower_extractions" ALTER COLUMN "raw_parts" SET DEFAULT '[]'`,
    );
    await queryRunner.query(
      `DROP TABLE "underwriting"."policy_rule_evaluations"`,
    );
    await queryRunner.query(`DROP TABLE "underwriting"."policy_rule_sets"`);
  }
}
