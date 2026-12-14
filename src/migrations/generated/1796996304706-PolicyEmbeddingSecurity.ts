import { MigrationInterface, QueryRunner } from "typeorm";

export class PolicyEmbeddingSecurity1796996304706 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const table of [
      "policy_chunk_acceptances",
      "policy_embedding_runs",
      "policy_vectors",
    ]) {
      await queryRunner.query(
        `ALTER TABLE underwriting.${table} ENABLE ROW LEVEL SECURITY`,
      );
      await queryRunner.query(
        `ALTER TABLE underwriting.${table} FORCE ROW LEVEL SECURITY`,
      );
      await queryRunner.query(
        `CREATE POLICY embedding_tenant ON underwriting.${table} USING (organization_id=nullif(current_setting('app.tenant_id',true),'')::uuid) WITH CHECK (organization_id=nullif(current_setting('app.tenant_id',true),'')::uuid)`,
      );
      await queryRunner.query(
        `GRANT SELECT,INSERT ON underwriting.${table} TO credit_risk_app`,
      );
    }
    await queryRunner.query(
      `CREATE TRIGGER immutable_chunk_acceptance BEFORE UPDATE OR DELETE ON underwriting.policy_chunk_acceptances FOR EACH ROW EXECUTE FUNCTION underwriting.protect_history()`,
    );
    await queryRunner.query(
      `CREATE TRIGGER immutable_policy_vectors BEFORE UPDATE OR DELETE ON underwriting.policy_vectors FOR EACH ROW EXECUTE FUNCTION underwriting.protect_history()`,
    );
    await queryRunner.query(
      `GRANT UPDATE(status,attempt_token,error_code,updated_at) ON underwriting.policy_embedding_runs TO credit_risk_app`,
    );
    await queryRunner.query(`CREATE FUNCTION underwriting.protect_embedding_run() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        IF TG_OP='DELETE' OR OLD.status='EMBEDDED' OR ROW(NEW.organization_id,NEW.id,NEW.chunk_run_id,NEW.acceptance_id,NEW.profile,NEW.provider,NEW.model,NEW.model_version,NEW.dimensions,NEW.created_at) IS DISTINCT FROM ROW(OLD.organization_id,OLD.id,OLD.chunk_run_id,OLD.acceptance_id,OLD.profile,OLD.provider,OLD.model,OLD.model_version,OLD.dimensions,OLD.created_at) THEN RAISE EXCEPTION 'Embedding source and completed runs are immutable'; END IF;RETURN NEW;
      END $$`);
    await queryRunner.query(
      `CREATE TRIGGER protect_embedding_run BEFORE UPDATE OR DELETE ON underwriting.policy_embedding_runs FOR EACH ROW EXECUTE FUNCTION underwriting.protect_embedding_run()`,
    );
  }
  public async down(): Promise<void> {
    throw new Error(
      "Security migrations require a reviewed forward correction",
    );
  }
}
