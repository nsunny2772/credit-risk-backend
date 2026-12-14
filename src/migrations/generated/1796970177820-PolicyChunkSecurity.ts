import { MigrationInterface, QueryRunner } from "typeorm";

export class PolicyChunkSecurity1796970177820 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const table of ["policy_chunk_runs", "policy_document_chunks"]) {
      await queryRunner.query(
        `ALTER TABLE underwriting.${table} ENABLE ROW LEVEL SECURITY`,
      );
      await queryRunner.query(
        `ALTER TABLE underwriting.${table} FORCE ROW LEVEL SECURITY`,
      );
      await queryRunner.query(
        `CREATE POLICY chunk_tenant ON underwriting.${table} USING (organization_id=nullif(current_setting('app.tenant_id',true),'')::uuid) WITH CHECK (organization_id=nullif(current_setting('app.tenant_id',true),'')::uuid)`,
      );
      await queryRunner.query(
        `GRANT SELECT,INSERT ON underwriting.${table} TO credit_risk_app`,
      );
    }
    await queryRunner.query(
      `GRANT UPDATE(status,attempt,attempt_token,error_code,metrics,tokenizer_version,updated_at) ON underwriting.policy_chunk_runs TO credit_risk_app`,
    );
    await queryRunner.query(`CREATE FUNCTION underwriting.protect_chunk_run() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        IF TG_OP='DELETE' OR OLD.status='CHUNKED' OR ROW(NEW.organization_id,NEW.id,NEW.extraction_id,NEW.document_id,NEW.policy_id,NEW.policy_version_id,NEW.pipeline_version,NEW.chunking_version,NEW.created_at) IS DISTINCT FROM ROW(OLD.organization_id,OLD.id,OLD.extraction_id,OLD.document_id,OLD.policy_id,OLD.policy_version_id,OLD.pipeline_version,OLD.chunking_version,OLD.created_at) THEN RAISE EXCEPTION 'Chunk provenance and completed runs are immutable'; END IF;
        RETURN NEW;
      END $$`);
    await queryRunner.query(
      `CREATE TRIGGER protect_chunk_run BEFORE UPDATE OR DELETE ON underwriting.policy_chunk_runs FOR EACH ROW EXECUTE FUNCTION underwriting.protect_chunk_run()`,
    );
    await queryRunner.query(
      `CREATE TRIGGER protect_document_chunks BEFORE UPDATE OR DELETE ON underwriting.policy_document_chunks FOR EACH ROW EXECUTE FUNCTION underwriting.protect_history()`,
    );
  }
  public async down(): Promise<void> {
    throw new Error(
      "Security migrations require a reviewed forward correction",
    );
  }
}
