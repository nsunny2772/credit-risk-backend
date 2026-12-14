import { MigrationInterface, QueryRunner } from "typeorm";

export class UnderwritingNamespace1796843404861 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.createSchema("underwriting", true);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropSchema("underwriting", true, false);
  }
}
