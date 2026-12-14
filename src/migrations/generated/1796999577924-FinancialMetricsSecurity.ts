import { MigrationInterface, QueryRunner } from "typeorm";

export class FinancialMetricsSecurity1796999577924 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE underwriting.financial_metric_runs ENABLE ROW LEVEL SECURITY`,
    );
    await queryRunner.query(
      `ALTER TABLE underwriting.financial_metric_runs FORCE ROW LEVEL SECURITY`,
    );
    await queryRunner.query(
      `CREATE POLICY financial_metric_tenant ON underwriting.financial_metric_runs USING (organization_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid) WITH CHECK (organization_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid)`,
    );
    await queryRunner.query(
      `GRANT SELECT,INSERT ON underwriting.financial_metric_runs TO credit_risk_app`,
    );
    await queryRunner.query(
      `CREATE TRIGGER immutable_financial_metrics BEFORE UPDATE OR DELETE ON underwriting.financial_metric_runs FOR EACH ROW EXECUTE FUNCTION underwriting.protect_history()`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TRIGGER immutable_financial_metrics ON underwriting.financial_metric_runs`,
    );
    await queryRunner.query(
      `REVOKE ALL ON underwriting.financial_metric_runs FROM credit_risk_app`,
    );
    await queryRunner.query(
      `DROP POLICY financial_metric_tenant ON underwriting.financial_metric_runs`,
    );
    await queryRunner.query(
      `ALTER TABLE underwriting.financial_metric_runs DISABLE ROW LEVEL SECURITY`,
    );
  }
}
