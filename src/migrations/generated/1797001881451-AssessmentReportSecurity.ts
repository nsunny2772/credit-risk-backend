import { MigrationInterface, QueryRunner } from "typeorm";

export class AssessmentReportSecurity1797001881451 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE underwriting.assessment_reports ENABLE ROW LEVEL SECURITY`,
    );
    await queryRunner.query(
      `ALTER TABLE underwriting.assessment_reports FORCE ROW LEVEL SECURITY`,
    );
    await queryRunner.query(
      `CREATE POLICY report_scope ON underwriting.assessment_reports USING (organization_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid) WITH CHECK (organization_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid)`,
    );
    await queryRunner.query(
      `GRANT SELECT,INSERT ON underwriting.assessment_reports TO credit_risk_app`,
    );
    await queryRunner.query(
      `GRANT UPDATE(status,sha256) ON underwriting.assessment_reports TO credit_risk_app`,
    );
    await queryRunner.query(`CREATE FUNCTION underwriting.protect_assessment_report() RETURNS trigger LANGUAGE plpgsql AS $body$
 BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'report history is retained'; END IF;
 IF OLD.status='ready' OR (to_jsonb(NEW)-ARRAY['status','sha256']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','sha256']) OR NEW.status<>'ready' OR NEW.sha256 IS NULL OR NEW.sha256 !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'report snapshots and ready artifacts are immutable'; END IF;
 RETURN NEW;
 END $body$`);
    await queryRunner.query(
      `CREATE TRIGGER protect_assessment_report BEFORE UPDATE OR DELETE ON underwriting.assessment_reports FOR EACH ROW EXECUTE FUNCTION underwriting.protect_assessment_report()`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TRIGGER protect_assessment_report ON underwriting.assessment_reports`,
    );
    await queryRunner.query(
      `DROP FUNCTION underwriting.protect_assessment_report()`,
    );
    await queryRunner.query(
      `REVOKE ALL ON underwriting.assessment_reports FROM credit_risk_app`,
    );
    await queryRunner.query(
      `DROP POLICY report_scope ON underwriting.assessment_reports`,
    );
    await queryRunner.query(
      `ALTER TABLE underwriting.assessment_reports DISABLE ROW LEVEL SECURITY`,
    );
  }
}
