import { MigrationInterface, QueryRunner } from "typeorm";

export class PolicyRemoval1797246773396 implements MigrationInterface {
  name = "PolicyRemoval1797246773396";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "underwriting"."document_removals" ("organization_id" uuid NOT NULL, "document_id" uuid NOT NULL, "removed_by" text NOT NULL, "removed_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_8a41ca02e15c84b602b1ca0b30b" PRIMARY KEY ("organization_id", "document_id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."document_removals" ADD CONSTRAINT "FK_8a41ca02e15c84b602b1ca0b30b" FOREIGN KEY ("organization_id", "document_id") REFERENCES "underwriting"."documents"("organization_id","id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "underwriting"."document_removals" DROP CONSTRAINT "FK_8a41ca02e15c84b602b1ca0b30b"`,
    );
    await queryRunner.query(`DROP TABLE "underwriting"."document_removals"`);
  }
}
