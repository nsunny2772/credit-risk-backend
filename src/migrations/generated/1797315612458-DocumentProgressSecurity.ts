import { MigrationInterface, QueryRunner } from "typeorm";

export class DocumentProgressSecurity1797315612458 implements MigrationInterface {
  name = "DocumentProgressSecurity1797315612458";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      "ALTER TABLE underwriting.document_progress_stages ENABLE ROW LEVEL SECURITY",
    );
    await queryRunner.query(
      "ALTER TABLE underwriting.document_progress_stages FORCE ROW LEVEL SECURITY",
    );
    await queryRunner.query(
      "CREATE POLICY progress_workspace ON underwriting.document_progress_stages USING (organization_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid) WITH CHECK (organization_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid)",
    );
    await queryRunner.query(
      "GRANT SELECT,INSERT,UPDATE ON underwriting.document_progress_stages TO credit_risk_app",
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      "REVOKE SELECT,INSERT,UPDATE ON underwriting.document_progress_stages FROM credit_risk_app",
    );
    await queryRunner.query(
      "DROP POLICY progress_workspace ON underwriting.document_progress_stages",
    );
  }
}
