import { MigrationInterface, QueryRunner } from "typeorm";

export class ApplicationLifecycleSecurity1796999009981 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `GRANT UPDATE(status,revision,updated_at) ON underwriting.applications TO credit_risk_app`,
    );
    await queryRunner.query(`CREATE FUNCTION underwriting.protect_application_lifecycle() RETURNS trigger LANGUAGE plpgsql AS $body$
 BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'application history is retained'; END IF;
 IF (to_jsonb(NEW)-ARRAY['status','revision','updated_at']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','revision','updated_at'])
 OR NEW.revision <> OLD.revision+1 OR NEW.updated_at < OLD.updated_at
 OR NOT ((OLD.status='draft' AND NEW.status='awaiting_evidence')
 OR (OLD.status='awaiting_evidence' AND NEW.status IN ('draft','ready_for_review'))
 OR (OLD.status='ready_for_review' AND NEW.status='awaiting_evidence'))
 THEN RAISE EXCEPTION 'invalid application lifecycle update'; END IF;
 RETURN NEW;
 END $body$`);
    await queryRunner.query(
      `CREATE TRIGGER protect_application_lifecycle BEFORE UPDATE OR DELETE ON underwriting.applications FOR EACH ROW EXECUTE FUNCTION underwriting.protect_application_lifecycle()`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TRIGGER protect_application_lifecycle ON underwriting.applications`,
    );
    await queryRunner.query(
      `DROP FUNCTION underwriting.protect_application_lifecycle()`,
    );
    await queryRunner.query(
      `REVOKE UPDATE(status,revision,updated_at) ON underwriting.applications FROM credit_risk_app`,
    );
  }
}
