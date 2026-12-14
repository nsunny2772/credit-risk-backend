import { MigrationInterface, QueryRunner } from "typeorm";

export class PolicyRemovalSecurity1797246775270 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      "ALTER TABLE underwriting.document_removals ENABLE ROW LEVEL SECURITY",
    );
    await queryRunner.query(
      "ALTER TABLE underwriting.document_removals FORCE ROW LEVEL SECURITY",
    );
    await queryRunner.query(
      "CREATE POLICY removal_workspace ON underwriting.document_removals USING (organization_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid) WITH CHECK (organization_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid AND removed_by=current_setting('app.user_id',true))",
    );
    await queryRunner.query(
      "GRANT SELECT,INSERT ON underwriting.document_removals TO credit_risk_app",
    );
    await queryRunner.query(
      "CREATE TRIGGER retain_document_removal BEFORE UPDATE OR DELETE ON underwriting.document_removals FOR EACH ROW EXECUTE FUNCTION underwriting.protect_history()",
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      "DROP TRIGGER retain_document_removal ON underwriting.document_removals",
    );
    await queryRunner.query(
      "DROP POLICY removal_workspace ON underwriting.document_removals",
    );
    await queryRunner.query(
      "REVOKE SELECT,INSERT ON underwriting.document_removals FROM credit_risk_app",
    );
  }
}
