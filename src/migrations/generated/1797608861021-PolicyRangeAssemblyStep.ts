import { MigrationInterface, QueryRunner } from "typeorm";

export class PolicyRangeAssemblyStep1797608861021 implements MigrationInterface {
  name = "PolicyRangeAssemblyStep1797608861021";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE "public"."policy_processing_step" ADD VALUE 'assembly'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."policy_processing_step_old" AS ENUM('validation', 'inspection', 'extraction', 'chunking', 'embedding', 'index_verification', 'publishing')`,
    );
    await queryRunner.query(
      `ALTER TABLE "policy_documents" ALTER COLUMN "current_step" TYPE "public"."policy_processing_step_old" USING "current_step"::"text"::"public"."policy_processing_step_old"`,
    );
    await queryRunner.query(`DROP TYPE "public"."policy_processing_step"`);
    await queryRunner.query(
      `ALTER TYPE "public"."policy_processing_step_old" RENAME TO "policy_processing_step"`,
    );
  }
}
