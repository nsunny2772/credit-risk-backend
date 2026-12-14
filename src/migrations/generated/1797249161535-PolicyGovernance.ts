import { MigrationInterface, QueryRunner } from "typeorm";

export class PolicyGovernance1797249161535 implements MigrationInterface {
  name = "PolicyGovernance1797249161535";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_versions" ADD "retired_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_versions" ADD "supersedes_version_id" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_versions" ADD CONSTRAINT "policy_version_not_self_replacement" CHECK (supersedes_version_id IS NULL OR supersedes_version_id<>id)`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_versions" ADD CONSTRAINT "policy_version_replacement_fk" FOREIGN KEY ("organization_id", "supersedes_version_id") REFERENCES "underwriting"."policy_versions"("organization_id","id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_versions" DROP CONSTRAINT "policy_version_replacement_fk"`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_versions" DROP CONSTRAINT "policy_version_not_self_replacement"`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_versions" DROP COLUMN "supersedes_version_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_versions" DROP COLUMN "retired_at"`,
    );
  }
}
