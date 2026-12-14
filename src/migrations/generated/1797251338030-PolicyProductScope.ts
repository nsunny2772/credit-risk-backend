import { MigrationInterface, QueryRunner } from "typeorm";

export class PolicyProductScope1797251338030 implements MigrationInterface {
  name = "PolicyProductScope1797251338030";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_versions" ADD "product_codes" text array NOT NULL DEFAULT '{}'::text[]`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_versions" DROP COLUMN "product_codes"`,
    );
  }
}
