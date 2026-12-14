import { MigrationInterface, QueryRunner } from "typeorm";

export class UnderwritingSecurity1796843455562 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      "CREATE OR REPLACE FUNCTION underwriting.protect_document()\n RETURNS trigger\n LANGUAGE plpgsql\nAS $function$\nBEGIN\n  IF TG_OP='DELETE' OR OLD.status='stored' OR NEW.organization_id<>OLD.organization_id OR NEW.id<>OLD.id OR (to_jsonb(NEW)-'status'-'stored_at') IS DISTINCT FROM (to_jsonb(OLD)-'status'-'stored_at') OR NEW.status<>'stored' OR NEW.stored_at IS NULL THEN\n    RAISE EXCEPTION 'Original document metadata is immutable';\n  END IF;\n  RETURN NEW;\nEND $function$\n",
    );
    await queryRunner.query(
      "CREATE OR REPLACE FUNCTION underwriting.protect_history()\n RETURNS trigger\n LANGUAGE plpgsql\nAS $function$ BEGIN RAISE EXCEPTION 'Underwriting audit history is immutable'; END $function$\n",
    );
    await queryRunner.query(
      "CREATE OR REPLACE FUNCTION underwriting.protect_policy_extraction()\n RETURNS trigger\n LANGUAGE plpgsql\nAS $function$\nBEGIN\n IF TG_OP='DELETE' OR OLD.normalized_key IS NOT NULL OR NEW.organization_id<>OLD.organization_id OR NEW.id<>OLD.id OR NEW.document_id<>OLD.document_id OR NEW.policy_version_id<>OLD.policy_version_id OR NEW.pipeline_version<>OLD.pipeline_version OR NEW.source_sha256<>OLD.source_sha256 OR NEW.storage_namespace<>OLD.storage_namespace OR NEW.client_request_token<>OLD.client_request_token OR NEW.requested_at<>OLD.requested_at OR NEW.parser_name<>OLD.parser_name OR (OLD.started_at IS NOT NULL AND NEW.started_at IS DISTINCT FROM OLD.started_at) OR NEW.get_calls<OLD.get_calls OR NEW.raw_bytes<OLD.raw_bytes OR (OLD.textract_job_id IS NOT NULL AND NEW.textract_job_id IS DISTINCT FROM OLD.textract_job_id) OR jsonb_array_length(NEW.raw_parts)<jsonb_array_length(OLD.raw_parts) OR (NEW.raw_parts @> OLD.raw_parts) IS NOT TRUE THEN\n  RAISE EXCEPTION 'Policy extraction source and saved artifacts are immutable';\n END IF;\n RETURN NEW;\nEND $function$\n",
    );
    await queryRunner.query(
      "CREATE INDEX applications_recent ON underwriting.applications USING btree (organization_id, created_at DESC, id)",
    );
    await queryRunner.query(
      "CREATE INDEX audit_recent ON underwriting.audit_events USING btree (organization_id, recorded_at DESC, id)",
    );
    await queryRunner.query(
      "CREATE INDEX tenant_policy_filters ON underwriting.policy_versions USING btree (organization_id, product_code, status, effective_from)",
    );
    await queryRunner.query(
      "CREATE INDEX tenant_policy_chunks ON underwriting.policy_chunks USING btree (organization_id, policy_version_id, embedding_revision)",
    );
    await queryRunner.query(
      "CREATE UNIQUE INDEX document_duplicates ON underwriting.documents USING btree (organization_id, kind, COALESCE(application_id, '00000000-0000-0000-0000-000000000000'::uuid), document_type, COALESCE(policy_key, ''::text), COALESCE(policy_version, ''::text), COALESCE(product_code, ''::text), sha256)",
    );
    await queryRunner.query(
      "CREATE INDEX document_listing ON underwriting.documents USING btree (organization_id, kind, application_id, id)",
    );
    await queryRunner.query(
      'ALTER TABLE underwriting."organizations" ENABLE ROW LEVEL SECURITY',
    );
    await queryRunner.query(
      'ALTER TABLE underwriting."organizations" FORCE ROW LEVEL SECURITY',
    );
    await queryRunner.query(
      'ALTER TABLE underwriting."memberships" ENABLE ROW LEVEL SECURITY',
    );
    await queryRunner.query(
      'ALTER TABLE underwriting."memberships" FORCE ROW LEVEL SECURITY',
    );
    await queryRunner.query(
      'ALTER TABLE underwriting."policy_versions" ENABLE ROW LEVEL SECURITY',
    );
    await queryRunner.query(
      'ALTER TABLE underwriting."policy_versions" FORCE ROW LEVEL SECURITY',
    );
    await queryRunner.query(
      'ALTER TABLE underwriting."documents" ENABLE ROW LEVEL SECURITY',
    );
    await queryRunner.query(
      'ALTER TABLE underwriting."documents" FORCE ROW LEVEL SECURITY',
    );
    await queryRunner.query(
      'ALTER TABLE underwriting."document_processing" ENABLE ROW LEVEL SECURITY',
    );
    await queryRunner.query(
      'ALTER TABLE underwriting."document_processing" FORCE ROW LEVEL SECURITY',
    );
    await queryRunner.query(
      'ALTER TABLE underwriting."policy_chunks" ENABLE ROW LEVEL SECURITY',
    );
    await queryRunner.query(
      'ALTER TABLE underwriting."policy_chunks" FORCE ROW LEVEL SECURITY',
    );
    await queryRunner.query(
      'ALTER TABLE underwriting."applications" ENABLE ROW LEVEL SECURITY',
    );
    await queryRunner.query(
      'ALTER TABLE underwriting."applications" FORCE ROW LEVEL SECURITY',
    );
    await queryRunner.query(
      'ALTER TABLE underwriting."audit_events" ENABLE ROW LEVEL SECURITY',
    );
    await queryRunner.query(
      'ALTER TABLE underwriting."audit_events" FORCE ROW LEVEL SECURITY',
    );
    await queryRunner.query(
      'ALTER TABLE underwriting."policy_extractions" ENABLE ROW LEVEL SECURITY',
    );
    await queryRunner.query(
      'ALTER TABLE underwriting."policy_extractions" FORCE ROW LEVEL SECURITY',
    );
    await queryRunner.query(
      "CREATE POLICY \"application_tenant\" ON underwriting.\"applications\" AS PERMISSIVE FOR ALL TO PUBLIC USING ((organization_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))",
    );
    await queryRunner.query(
      "CREATE POLICY \"audit_tenant_insert\" ON underwriting.\"audit_events\" AS PERMISSIVE FOR INSERT TO PUBLIC WITH CHECK (((organization_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (actor_subject = current_setting('app.user_id'::text, true))))",
    );
    await queryRunner.query(
      "CREATE POLICY \"audit_tenant_read\" ON underwriting.\"audit_events\" AS PERMISSIVE FOR SELECT TO PUBLIC USING ((organization_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))",
    );
    await queryRunner.query(
      "CREATE POLICY \"processing_tenant\" ON underwriting.\"document_processing\" AS PERMISSIVE FOR ALL TO PUBLIC USING ((organization_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))",
    );
    await queryRunner.query(
      "CREATE POLICY \"document_tenant\" ON underwriting.\"documents\" AS PERMISSIVE FOR ALL TO PUBLIC USING ((organization_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))",
    );
    await queryRunner.query(
      "CREATE POLICY \"membership_bootstrap\" ON underwriting.\"memberships\" AS PERMISSIVE FOR INSERT TO PUBLIC WITH CHECK (((organization_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (subject = current_setting('app.user_id'::text, true)) AND (role = 'owner'::text) AND (EXISTS ( SELECT 1\n   FROM underwriting.organizations o\n  WHERE ((o.id = memberships.organization_id) AND (o.created_by = current_setting('app.user_id'::text, true)))))))",
    );
    await queryRunner.query(
      'CREATE POLICY "membership_read" ON underwriting."memberships" AS PERMISSIVE FOR SELECT TO PUBLIC USING ((subject = current_setting(\'app.user_id\'::text, true)))',
    );
    await queryRunner.query(
      "CREATE POLICY \"organization_insert\" ON underwriting.\"organizations\" AS PERMISSIVE FOR INSERT TO PUBLIC WITH CHECK (((id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (created_by = current_setting('app.user_id'::text, true))))",
    );
    await queryRunner.query(
      "CREATE POLICY \"organization_read\" ON underwriting.\"organizations\" AS PERMISSIVE FOR SELECT TO PUBLIC USING (((id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) OR (EXISTS ( SELECT 1\n   FROM underwriting.memberships m\n  WHERE ((m.organization_id = organizations.id) AND (m.subject = current_setting('app.user_id'::text, true)) AND m.active)))))",
    );
    await queryRunner.query(
      "CREATE POLICY \"chunk_tenant\" ON underwriting.\"policy_chunks\" AS PERMISSIVE FOR ALL TO PUBLIC USING ((organization_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))",
    );
    await queryRunner.query(
      "CREATE POLICY \"extraction_tenant\" ON underwriting.\"policy_extractions\" AS PERMISSIVE FOR ALL TO PUBLIC USING ((organization_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))",
    );
    await queryRunner.query(
      "CREATE POLICY \"policy_tenant\" ON underwriting.\"policy_versions\" AS PERMISSIVE FOR ALL TO PUBLIC USING ((organization_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))",
    );
    await queryRunner.query(
      "CREATE TRIGGER immutable_audit BEFORE DELETE OR UPDATE ON underwriting.audit_events FOR EACH ROW EXECUTE FUNCTION underwriting.protect_history()",
    );
    await queryRunner.query(
      "CREATE TRIGGER immutable_policy_chunks BEFORE DELETE OR UPDATE ON underwriting.policy_chunks FOR EACH ROW EXECUTE FUNCTION underwriting.protect_history()",
    );
    await queryRunner.query(
      "CREATE TRIGGER protect_document BEFORE DELETE OR UPDATE ON underwriting.documents FOR EACH ROW EXECUTE FUNCTION underwriting.protect_document()",
    );
    await queryRunner.query(
      "CREATE TRIGGER protect_policy_extraction BEFORE DELETE OR UPDATE ON underwriting.policy_extractions FOR EACH ROW EXECUTE FUNCTION underwriting.protect_policy_extraction()",
    );
    await queryRunner.query(
      'GRANT INSERT ON underwriting."applications" TO "credit_risk_app"',
    );
    await queryRunner.query(
      'GRANT SELECT ON underwriting."applications" TO "credit_risk_app"',
    );
    await queryRunner.query(
      'GRANT INSERT ON underwriting."audit_events" TO "credit_risk_app"',
    );
    await queryRunner.query(
      'GRANT SELECT ON underwriting."audit_events" TO "credit_risk_app"',
    );
    await queryRunner.query(
      'GRANT INSERT ON underwriting."document_processing" TO "credit_risk_app"',
    );
    await queryRunner.query(
      'GRANT SELECT ON underwriting."document_processing" TO "credit_risk_app"',
    );
    await queryRunner.query(
      'GRANT INSERT ON underwriting."documents" TO "credit_risk_app"',
    );
    await queryRunner.query(
      'GRANT SELECT ON underwriting."documents" TO "credit_risk_app"',
    );
    await queryRunner.query(
      'GRANT INSERT ON underwriting."memberships" TO "credit_risk_app"',
    );
    await queryRunner.query(
      'GRANT SELECT ON underwriting."memberships" TO "credit_risk_app"',
    );
    await queryRunner.query(
      'GRANT INSERT ON underwriting."organizations" TO "credit_risk_app"',
    );
    await queryRunner.query(
      'GRANT SELECT ON underwriting."organizations" TO "credit_risk_app"',
    );
    await queryRunner.query(
      'GRANT SELECT ON underwriting."policy_chunks" TO "credit_risk_app"',
    );
    await queryRunner.query(
      'GRANT INSERT ON underwriting."policy_extractions" TO "credit_risk_app"',
    );
    await queryRunner.query(
      'GRANT SELECT ON underwriting."policy_extractions" TO "credit_risk_app"',
    );
    await queryRunner.query(
      'GRANT INSERT ON underwriting."policy_versions" TO "credit_risk_app"',
    );
    await queryRunner.query(
      'GRANT SELECT ON underwriting."policy_versions" TO "credit_risk_app"',
    );
    await queryRunner.query(
      'GRANT UPDATE ("attempt") ON underwriting."document_processing" TO "credit_risk_app"',
    );
    await queryRunner.query(
      'GRANT UPDATE ("attempt_token") ON underwriting."document_processing" TO "credit_risk_app"',
    );
    await queryRunner.query(
      'GRANT UPDATE ("error_category") ON underwriting."document_processing" TO "credit_risk_app"',
    );
    await queryRunner.query(
      'GRANT UPDATE ("status") ON underwriting."document_processing" TO "credit_risk_app"',
    );
    await queryRunner.query(
      'GRANT UPDATE ("updated_at") ON underwriting."document_processing" TO "credit_risk_app"',
    );
    await queryRunner.query(
      'GRANT UPDATE ("status") ON underwriting."documents" TO "credit_risk_app"',
    );
    await queryRunner.query(
      'GRANT UPDATE ("stored_at") ON underwriting."documents" TO "credit_risk_app"',
    );
    await queryRunner.query(
      'GRANT UPDATE ("completed_at") ON underwriting."policy_extractions" TO "credit_risk_app"',
    );
    await queryRunner.query(
      'GRANT UPDATE ("get_calls") ON underwriting."policy_extractions" TO "credit_risk_app"',
    );
    await queryRunner.query(
      'GRANT UPDATE ("next_token") ON underwriting."policy_extractions" TO "credit_risk_app"',
    );
    await queryRunner.query(
      'GRANT UPDATE ("normalized_bytes") ON underwriting."policy_extractions" TO "credit_risk_app"',
    );
    await queryRunner.query(
      'GRANT UPDATE ("normalized_key") ON underwriting."policy_extractions" TO "credit_risk_app"',
    );
    await queryRunner.query(
      'GRANT UPDATE ("normalized_sha256") ON underwriting."policy_extractions" TO "credit_risk_app"',
    );
    await queryRunner.query(
      'GRANT UPDATE ("page_count") ON underwriting."policy_extractions" TO "credit_risk_app"',
    );
    await queryRunner.query(
      'GRANT UPDATE ("parser_version") ON underwriting."policy_extractions" TO "credit_risk_app"',
    );
    await queryRunner.query(
      'GRANT UPDATE ("quality") ON underwriting."policy_extractions" TO "credit_risk_app"',
    );
    await queryRunner.query(
      'GRANT UPDATE ("raw_bytes") ON underwriting."policy_extractions" TO "credit_risk_app"',
    );
    await queryRunner.query(
      'GRANT UPDATE ("raw_parts") ON underwriting."policy_extractions" TO "credit_risk_app"',
    );
    await queryRunner.query(
      'GRANT UPDATE ("started_at") ON underwriting."policy_extractions" TO "credit_risk_app"',
    );
    await queryRunner.query(
      'GRANT UPDATE ("textract_job_id") ON underwriting."policy_extractions" TO "credit_risk_app"',
    );
    await queryRunner.query(
      'GRANT UPDATE ("textract_status") ON underwriting."policy_extractions" TO "credit_risk_app"',
    );
    await queryRunner.query(
      'GRANT USAGE ON SCHEMA underwriting TO "credit_risk_app"',
    );
  }

  public async down(): Promise<void> {
    throw new Error(
      "Security migrations require a reviewed forward correction",
    );
  }
}
