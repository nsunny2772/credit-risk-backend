import { MigrationInterface, QueryRunner } from "typeorm";

export class PolicyMetadataSecurity1797243008808 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      "ALTER TABLE underwriting.policy_metadata ENABLE ROW LEVEL SECURITY",
    );
    await queryRunner.query(
      "ALTER TABLE underwriting.policy_metadata FORCE ROW LEVEL SECURITY",
    );
    await queryRunner.query(
      "CREATE POLICY metadata_workspace ON underwriting.policy_metadata USING (organization_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid) WITH CHECK (organization_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid)",
    );
    await queryRunner.query(
      "GRANT SELECT,INSERT,UPDATE ON underwriting.policy_metadata TO credit_risk_app",
    );
    await queryRunner.query(
      "GRANT UPDATE(title,policy_key,version,product_code) ON underwriting.policy_versions TO credit_risk_app",
    );
    await queryRunner.query(
      "CREATE FUNCTION underwriting.protect_policy_metadata() RETURNS trigger LANGUAGE plpgsql AS $body$\nBEGIN\n IF TG_OP='DELETE' OR OLD.status='READY' OR\n ROW(NEW.organization_id,NEW.id,NEW.document_id,NEW.policy_version_id,NEW.extraction_id,NEW.metadata_version,NEW.source_sha256,NEW.created_at) IS DISTINCT FROM ROW(OLD.organization_id,OLD.id,OLD.document_id,OLD.policy_version_id,OLD.extraction_id,OLD.metadata_version,OLD.source_sha256,OLD.created_at) OR\n (OLD.extracted IS NOT NULL AND NEW.extracted IS DISTINCT FROM OLD.extracted) OR (OLD.llm_attempted AND NOT NEW.llm_attempted) OR NEW.revision<OLD.revision\n THEN RAISE EXCEPTION 'Metadata source, extracted evidence and accepted values are immutable'; END IF;\n RETURN NEW;\nEND $body$",
    );
    await queryRunner.query(
      "CREATE TRIGGER protect_policy_metadata BEFORE UPDATE OR DELETE ON underwriting.policy_metadata FOR EACH ROW EXECUTE FUNCTION underwriting.protect_policy_metadata()",
    );
    await queryRunner.query(
      "CREATE OR REPLACE FUNCTION underwriting.protect_policy_version() RETURNS trigger LANGUAGE plpgsql AS $body$\n BEGIN\n IF TG_OP='DELETE' THEN RAISE EXCEPTION 'policy history is retained'; END IF;\n IF OLD.status='draft' AND NEW.status='draft' AND\n (to_jsonb(NEW)-ARRAY['title','policy_key','version','product_code']) IS NOT DISTINCT FROM (to_jsonb(OLD)-ARRAY['title','policy_key','version','product_code']) AND EXISTS (\n SELECT 1 FROM underwriting.policy_metadata m JOIN underwriting.documents d ON d.organization_id=m.organization_id AND d.id=m.document_id\n WHERE m.organization_id=NEW.organization_id AND m.policy_version_id=NEW.id AND m.status='READY' AND d.upload_first\n AND NEW.title=m.values->>'title' AND NEW.policy_key=m.values->>'policyReference' AND NEW.version=m.values->>'version' AND NEW.product_code=m.values->>'loanProduct'\n ) THEN RETURN NEW; END IF;\n IF (to_jsonb(NEW)-ARRAY['status','effective_from','effective_to','approved_by','approved_at']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','effective_from','effective_to','approved_by','approved_at']) THEN RAISE EXCEPTION 'policy source is immutable'; END IF;\n IF OLD.status='draft' AND NEW.status='approved' THEN\n   IF NEW.approved_by IS NULL OR (NEW.approved_by=NEW.created_by AND NOT (NEW.approved_by='local-workbench-operator' AND COALESCE(current_setting('app.policy_approval_mode',true),'independent')='shared_operator')) OR NEW.approved_at IS NULL OR NEW.effective_from IS NULL THEN RAISE EXCEPTION 'independent policy approval required'; END IF;\n ELSIF OLD.status='approved' AND NEW.status='retired' THEN\n   IF NEW.effective_from IS DISTINCT FROM OLD.effective_from OR NEW.effective_to IS DISTINCT FROM OLD.effective_to OR NEW.approved_by IS DISTINCT FROM OLD.approved_by OR NEW.approved_at IS DISTINCT FROM OLD.approved_at THEN RAISE EXCEPTION 'policy approval history is immutable'; END IF;\n ELSE RAISE EXCEPTION 'invalid policy lifecycle'; END IF;\n RETURN NEW;\n END $body$",
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      "CREATE OR REPLACE FUNCTION underwriting.protect_policy_version() RETURNS trigger LANGUAGE plpgsql AS $body$\n BEGIN\n IF TG_OP='DELETE' THEN RAISE EXCEPTION 'policy history is retained'; END IF;\n IF (to_jsonb(NEW)-ARRAY['status','effective_from','effective_to','approved_by','approved_at']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','effective_from','effective_to','approved_by','approved_at']) THEN RAISE EXCEPTION 'policy source is immutable'; END IF;\n IF OLD.status='draft' AND NEW.status='approved' THEN\n   IF NEW.approved_by IS NULL OR NEW.approved_by=NEW.created_by OR NEW.approved_at IS NULL OR NEW.effective_from IS NULL THEN RAISE EXCEPTION 'independent policy approval required'; END IF;\n ELSIF OLD.status='approved' AND NEW.status='retired' THEN\n   IF NEW.effective_from IS DISTINCT FROM OLD.effective_from OR NEW.effective_to IS DISTINCT FROM OLD.effective_to OR NEW.approved_by IS DISTINCT FROM OLD.approved_by OR NEW.approved_at IS DISTINCT FROM OLD.approved_at THEN RAISE EXCEPTION 'policy approval history is immutable'; END IF;\n ELSE RAISE EXCEPTION 'invalid policy lifecycle'; END IF;\n RETURN NEW;\n END $body$",
    );
    await queryRunner.query(
      "DROP TRIGGER protect_policy_metadata ON underwriting.policy_metadata",
    );
    await queryRunner.query(
      "DROP FUNCTION underwriting.protect_policy_metadata()",
    );
    await queryRunner.query(
      "DROP POLICY metadata_workspace ON underwriting.policy_metadata",
    );
    await queryRunner.query(
      "REVOKE UPDATE(title,policy_key,version,product_code) ON underwriting.policy_versions FROM credit_risk_app",
    );
    await queryRunner.query(
      "REVOKE SELECT,INSERT,UPDATE ON underwriting.policy_metadata FROM credit_risk_app",
    );
  }
}
