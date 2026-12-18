import { MigrationInterface, QueryRunner } from "typeorm";

export class DropUnderwritingWorkbench1797598165000
  implements MigrationInterface
{
  name = "DropUnderwritingWorkbench1797598165000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP SCHEMA IF EXISTS "underwriting" CASCADE`);
  }

  public async down(): Promise<void> {
    throw new Error(
      "The removed underwriting workbench cannot be restored by reverting this migration",
    );
  }
}
