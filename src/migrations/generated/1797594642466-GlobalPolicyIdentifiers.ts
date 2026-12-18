import { MigrationInterface, QueryRunner } from "typeorm";

export class GlobalPolicyIdentifiers1797594642466 implements MigrationInterface {
    name = 'GlobalPolicyIdentifiers1797594642466'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "underwriting"."policy_versions" ALTER COLUMN "product_codes" SET DEFAULT '{}'::text[]`);
        await queryRunner.query(`CREATE UNIQUE INDEX "documents_global_id_key" ON "underwriting"."documents"  ("id") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "policy_versions_global_id_key" ON "underwriting"."policy_versions"  ("id") `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "underwriting"."policy_versions_global_id_key"`);
        await queryRunner.query(`DROP INDEX "underwriting"."documents_global_id_key"`);
        await queryRunner.query(`ALTER TABLE "underwriting"."policy_versions" ALTER COLUMN "product_codes" SET DEFAULT '{}'`);
    }

}
