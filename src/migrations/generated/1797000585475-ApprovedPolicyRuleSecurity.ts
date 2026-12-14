import { MigrationInterface, QueryRunner } from "typeorm";

export class ApprovedPolicyRuleSecurity1797000585475 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const table of ["policy_rule_sets", "policy_rule_evaluations"]) {
      await queryRunner.query(
        `ALTER TABLE underwriting.${table} ENABLE ROW LEVEL SECURITY`,
      );
      await queryRunner.query(
        `ALTER TABLE underwriting.${table} FORCE ROW LEVEL SECURITY`,
      );
      await queryRunner.query(
        `CREATE POLICY ${table}_tenant ON underwriting.${table} USING (organization_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid) WITH CHECK (organization_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid)`,
      );
      await queryRunner.query(
        `GRANT SELECT,INSERT ON underwriting.${table} TO credit_risk_app`,
      );
    }
    await queryRunner.query(
      `CREATE UNIQUE INDEX one_active_policy_rule_set ON underwriting.policy_rule_sets(organization_id,policy_version_id) WHERE status='active'`,
    );
    await queryRunner.query(
      `GRANT UPDATE(status,reviewed_by,reviewed_at,activated_by,activated_at) ON underwriting.policy_rule_sets TO credit_risk_app`,
    );
    await queryRunner.query(
      `CREATE TRIGGER immutable_rule_evaluations BEFORE UPDATE OR DELETE ON underwriting.policy_rule_evaluations FOR EACH ROW EXECUTE FUNCTION underwriting.protect_history()`,
    );
    await queryRunner.query(`CREATE FUNCTION underwriting.protect_policy_rule_set() RETURNS trigger LANGUAGE plpgsql AS $body$
 BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'rule history is retained'; END IF;
 IF (to_jsonb(NEW)-ARRAY['status','reviewed_by','reviewed_at','activated_by','activated_at']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','reviewed_by','reviewed_at','activated_by','activated_at']) THEN RAISE EXCEPTION 'rule definition is immutable'; END IF;
 IF OLD.status='candidate' AND NEW.status='reviewed' THEN
   IF NEW.reviewed_by IS NULL OR NEW.reviewed_by=NEW.created_by OR NEW.reviewed_at IS NULL OR NEW.activated_by IS DISTINCT FROM OLD.activated_by OR NEW.activated_at IS DISTINCT FROM OLD.activated_at THEN RAISE EXCEPTION 'independent rule review required'; END IF;
 ELSIF OLD.status='reviewed' AND NEW.status='active' THEN
   IF NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at OR NEW.activated_by IS NULL OR NEW.activated_at IS NULL THEN RAISE EXCEPTION 'invalid rule activation'; END IF;
 ELSIF OLD.status='active' AND NEW.status='retired' THEN
   IF NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at OR NEW.activated_by IS DISTINCT FROM OLD.activated_by OR NEW.activated_at IS DISTINCT FROM OLD.activated_at THEN RAISE EXCEPTION 'rule approval history is immutable'; END IF;
 ELSE RAISE EXCEPTION 'invalid rule lifecycle'; END IF;
 RETURN NEW;
 END $body$`);
    await queryRunner.query(
      `CREATE TRIGGER protect_policy_rule_set BEFORE UPDATE OR DELETE ON underwriting.policy_rule_sets FOR EACH ROW EXECUTE FUNCTION underwriting.protect_policy_rule_set()`,
    );
    await queryRunner.query(
      `GRANT UPDATE(status,effective_from,effective_to,approved_by,approved_at) ON underwriting.policy_versions TO credit_risk_app`,
    );
    await queryRunner.query(`CREATE FUNCTION underwriting.protect_policy_version() RETURNS trigger LANGUAGE plpgsql AS $body$
 BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'policy history is retained'; END IF;
 IF (to_jsonb(NEW)-ARRAY['status','effective_from','effective_to','approved_by','approved_at']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','effective_from','effective_to','approved_by','approved_at']) THEN RAISE EXCEPTION 'policy source is immutable'; END IF;
 IF OLD.status='draft' AND NEW.status='approved' THEN
   IF NEW.approved_by IS NULL OR NEW.approved_by=NEW.created_by OR NEW.approved_at IS NULL OR NEW.effective_from IS NULL THEN RAISE EXCEPTION 'independent policy approval required'; END IF;
 ELSIF OLD.status='approved' AND NEW.status='retired' THEN
   IF NEW.effective_from IS DISTINCT FROM OLD.effective_from OR NEW.effective_to IS DISTINCT FROM OLD.effective_to OR NEW.approved_by IS DISTINCT FROM OLD.approved_by OR NEW.approved_at IS DISTINCT FROM OLD.approved_at THEN RAISE EXCEPTION 'policy approval history is immutable'; END IF;
 ELSE RAISE EXCEPTION 'invalid policy lifecycle'; END IF;
 RETURN NEW;
 END $body$`);
    await queryRunner.query(
      `CREATE TRIGGER protect_policy_version BEFORE UPDATE OR DELETE ON underwriting.policy_versions FOR EACH ROW EXECUTE FUNCTION underwriting.protect_policy_version()`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TRIGGER protect_policy_version ON underwriting.policy_versions`,
    );
    await queryRunner.query(
      `DROP FUNCTION underwriting.protect_policy_version()`,
    );
    await queryRunner.query(
      `REVOKE UPDATE(status,effective_from,effective_to,approved_by,approved_at) ON underwriting.policy_versions FROM credit_risk_app`,
    );
    await queryRunner.query(
      `DROP TRIGGER protect_policy_rule_set ON underwriting.policy_rule_sets`,
    );
    await queryRunner.query(
      `DROP FUNCTION underwriting.protect_policy_rule_set()`,
    );
    await queryRunner.query(
      `DROP TRIGGER immutable_rule_evaluations ON underwriting.policy_rule_evaluations`,
    );
    await queryRunner.query(
      `DROP INDEX underwriting.one_active_policy_rule_set`,
    );
    for (const table of ["policy_rule_sets", "policy_rule_evaluations"]) {
      await queryRunner.query(
        `REVOKE ALL ON underwriting.${table} FROM credit_risk_app`,
      );
      await queryRunner.query(
        `DROP POLICY ${table}_tenant ON underwriting.${table}`,
      );
      await queryRunner.query(
        `ALTER TABLE underwriting.${table} DISABLE ROW LEVEL SECURITY`,
      );
    }
  }
}
