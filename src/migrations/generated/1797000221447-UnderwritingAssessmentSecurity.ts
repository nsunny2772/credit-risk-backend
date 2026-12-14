import { MigrationInterface, QueryRunner } from "typeorm";

export class UnderwritingAssessmentSecurity1797000221447 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE underwriting.assessment_runs ENABLE ROW LEVEL SECURITY`,
    );
    await queryRunner.query(
      `ALTER TABLE underwriting.assessment_runs FORCE ROW LEVEL SECURITY`,
    );
    await queryRunner.query(
      `CREATE POLICY assessment_run_tenant ON underwriting.assessment_runs USING (organization_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid) WITH CHECK (organization_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid)`,
    );
    await queryRunner.query(
      `GRANT SELECT,INSERT ON underwriting.assessment_runs TO credit_risk_app`,
    );
    await queryRunner.query(
      `GRANT UPDATE(agents,status,updated_at) ON underwriting.assessment_runs TO credit_risk_app`,
    );
    await queryRunner.query(`CREATE FUNCTION underwriting.protect_assessment_run() RETURNS trigger LANGUAGE plpgsql AS $body$
 DECLARE agent text;
 BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'assessment history is retained'; END IF;
 IF OLD.status IN ('completed','partial_failure') OR
 (to_jsonb(NEW)-ARRAY['agents','status','updated_at']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['agents','status','updated_at'])
 THEN RAISE EXCEPTION 'immutable assessment context'; END IF;
 FOREACH agent IN ARRAY ARRAY['cash_flow','credit_history','debt_capacity','policy_compliance'] LOOP
 IF OLD.agents->agent->>'status'='completed' AND OLD.agents->agent IS DISTINCT FROM NEW.agents->agent
 THEN RAISE EXCEPTION 'successful agent outcomes are retained'; END IF;
 END LOOP;
 RETURN NEW;
 END $body$`);
    await queryRunner.query(
      `CREATE TRIGGER protect_assessment_run BEFORE UPDATE OR DELETE ON underwriting.assessment_runs FOR EACH ROW EXECUTE FUNCTION underwriting.protect_assessment_run()`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TRIGGER protect_assessment_run ON underwriting.assessment_runs`,
    );
    await queryRunner.query(
      `DROP FUNCTION underwriting.protect_assessment_run()`,
    );
    await queryRunner.query(
      `REVOKE ALL ON underwriting.assessment_runs FROM credit_risk_app`,
    );
    await queryRunner.query(
      `DROP POLICY assessment_run_tenant ON underwriting.assessment_runs`,
    );
    await queryRunner.query(
      `ALTER TABLE underwriting.assessment_runs DISABLE ROW LEVEL SECURITY`,
    );
  }
}
