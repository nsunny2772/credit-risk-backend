import { MigrationInterface, QueryRunner } from "typeorm";

export class ApplicationLifecycle1796998999776 implements MigrationInterface {
  name = "ApplicationLifecycle1796998999776";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "underwriting"."applications" ADD "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."applications" ADD "revision" integer NOT NULL DEFAULT '1'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "underwriting"."applications" DROP COLUMN "revision"`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."applications" DROP COLUMN "updated_at"`,
    );
  }
}
