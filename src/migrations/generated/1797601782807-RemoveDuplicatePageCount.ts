import { MigrationInterface, QueryRunner } from "typeorm";

export class RemoveDuplicatePageCount1797601782807 implements MigrationInterface {
  name = "RemoveDuplicatePageCount1797601782807";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "policy_processing_runs" DROP CONSTRAINT "CHK_6c883ce6d1e713c664cd3d7e31"`,
    );
    await queryRunner.query(
      `ALTER TABLE "policy_processing_runs" DROP CONSTRAINT "CHK_76dfc244043ae3ab2b4f65dd7c"`,
    );
    await queryRunner.query(
      `ALTER TABLE "policy_processing_runs" DROP COLUMN "total_pages"`,
    );
    await queryRunner.query(
      `ALTER TABLE "policy_processing_runs" ADD CONSTRAINT "CHK_2f1cc62586b6b1585ea0a2e639" CHECK ("processed_pages" >= 0)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "policy_processing_runs" DROP CONSTRAINT "CHK_2f1cc62586b6b1585ea0a2e639"`,
    );
    await queryRunner.query(
      `ALTER TABLE "policy_processing_runs" ADD "total_pages" integer`,
    );
    await queryRunner.query(
      `ALTER TABLE "policy_processing_runs" ADD CONSTRAINT "CHK_76dfc244043ae3ab2b4f65dd7c" CHECK (((processed_pages >= 0) AND ((total_pages IS NULL) OR (processed_pages <= total_pages))))`,
    );
    await queryRunner.query(
      `ALTER TABLE "policy_processing_runs" ADD CONSTRAINT "CHK_6c883ce6d1e713c664cd3d7e31" CHECK (((total_pages IS NULL) OR (total_pages > 0)))`,
    );
  }
}
