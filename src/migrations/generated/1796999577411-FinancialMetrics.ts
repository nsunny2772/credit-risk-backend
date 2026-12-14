import { MigrationInterface, QueryRunner } from "typeorm";

export class FinancialMetrics1796999577411 implements MigrationInterface {
  name = "FinancialMetrics1796999577411";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "underwriting"."financial_metric_runs" ("organization_id" uuid NOT NULL, "id" uuid NOT NULL, "application_id" uuid NOT NULL, "application_revision" integer NOT NULL, "inputs" jsonb NOT NULL, "result" jsonb NOT NULL, "verified_by" text NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_fe05485f5d02d4c1fbf8c3e0678" PRIMARY KEY ("organization_id", "id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."borrower_extractions" ALTER COLUMN "raw_parts" SET DEFAULT '[]'::jsonb`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."financial_metric_runs" ADD CONSTRAINT "FK_278a2d5ba201688262c20847d2e" FOREIGN KEY ("organization_id", "application_id") REFERENCES "underwriting"."applications"("organization_id","id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "underwriting"."financial_metric_runs" DROP CONSTRAINT "FK_278a2d5ba201688262c20847d2e"`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."borrower_extractions" ALTER COLUMN "raw_parts" SET DEFAULT '[]'`,
    );
    await queryRunner.query(
      `DROP TABLE "underwriting"."financial_metric_runs"`,
    );
  }
}
