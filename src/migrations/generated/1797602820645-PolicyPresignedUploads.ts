import { MigrationInterface, QueryRunner } from "typeorm";

export class PolicyPresignedUploads1797602820645 implements MigrationInterface {
  name = "PolicyPresignedUploads1797602820645";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "policy_documents" ADD "file_size" integer`,
    );
    await queryRunner.query(
      `ALTER TABLE "policy_documents" ADD "uploaded_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TABLE "policy_documents" ADD CONSTRAINT "CHK_7ce471f60fa969d3bf52ce02df" CHECK ("file_size" IS NULL OR "file_size" BETWEEN 1 AND 20971520)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "policy_documents" DROP CONSTRAINT "CHK_7ce471f60fa969d3bf52ce02df"`,
    );
    await queryRunner.query(
      `ALTER TABLE "policy_documents" DROP COLUMN "uploaded_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "policy_documents" DROP COLUMN "file_size"`,
    );
  }
}
