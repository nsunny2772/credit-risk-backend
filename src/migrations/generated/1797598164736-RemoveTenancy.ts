import { MigrationInterface, QueryRunner } from "typeorm";

const tables = [
  "applications",
  "assessment_reports",
  "assessment_runs",
  "audit_events",
  "borrower_extractions",
  "document_processing",
  "document_progress_stages",
  "document_removals",
  "documents",
  "financial_metric_runs",
  "memberships",
  "organizations",
  "policy_chunk_acceptances",
  "policy_chunk_runs",
  "policy_chunks",
  "policy_document_chunks",
  "policy_embedding_runs",
  "policy_extractions",
  "policy_metadata",
  "policy_rule_evaluations",
  "policy_rule_sets",
  "policy_vectors",
  "policy_versions",
  "review_events",
];

const tenantOwnedTables = tables.filter(
  (table) => !["organizations", "memberships"].includes(table),
);

const protectDocument = `CREATE OR REPLACE FUNCTION underwriting.protect_document()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF TG_OP='DELETE' OR OLD.status='stored' OR NEW.id<>OLD.id OR (to_jsonb(NEW)-'status'-'stored_at') IS DISTINCT FROM (to_jsonb(OLD)-'status'-'stored_at') OR NEW.status<>'stored' OR NEW.stored_at IS NULL THEN
    RAISE EXCEPTION 'Original document metadata is immutable';
  END IF;
  RETURN NEW;
END $function$`;

const protectPolicyExtraction = `CREATE OR REPLACE FUNCTION underwriting.protect_policy_extraction()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
 IF TG_OP='DELETE' OR OLD.normalized_key IS NOT NULL OR NEW.id<>OLD.id OR NEW.document_id<>OLD.document_id OR NEW.policy_version_id<>OLD.policy_version_id OR NEW.pipeline_version<>OLD.pipeline_version OR NEW.source_sha256<>OLD.source_sha256 OR NEW.storage_namespace<>OLD.storage_namespace OR NEW.client_request_token<>OLD.client_request_token OR NEW.requested_at<>OLD.requested_at OR NEW.parser_name<>OLD.parser_name OR (OLD.started_at IS NOT NULL AND NEW.started_at IS DISTINCT FROM OLD.started_at) OR NEW.get_calls<OLD.get_calls OR NEW.raw_bytes<OLD.raw_bytes OR (OLD.textract_job_id IS NOT NULL AND NEW.textract_job_id IS DISTINCT FROM OLD.textract_job_id) OR jsonb_array_length(NEW.raw_parts)<jsonb_array_length(OLD.raw_parts) OR (NEW.raw_parts @> OLD.raw_parts) IS NOT TRUE THEN
  RAISE EXCEPTION 'Policy extraction source and saved artifacts are immutable';
 END IF;
 RETURN NEW;
END $function$`;

const protectChunkRun = `CREATE OR REPLACE FUNCTION underwriting.protect_chunk_run()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$ BEGIN
        IF TG_OP='DELETE' OR OLD.status='CHUNKED' OR ROW(NEW.id,NEW.extraction_id,NEW.document_id,NEW.policy_id,NEW.policy_version_id,NEW.pipeline_version,NEW.chunking_version,NEW.created_at) IS DISTINCT FROM ROW(OLD.id,OLD.extraction_id,OLD.document_id,OLD.policy_id,OLD.policy_version_id,OLD.pipeline_version,OLD.chunking_version,OLD.created_at) THEN RAISE EXCEPTION 'Chunk provenance and completed runs are immutable'; END IF;
        RETURN NEW;
      END $function$`;

const protectEmbeddingRun = `CREATE OR REPLACE FUNCTION underwriting.protect_embedding_run()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$ BEGIN
        IF TG_OP='DELETE' OR OLD.status='EMBEDDED' OR ROW(NEW.id,NEW.chunk_run_id,NEW.acceptance_id,NEW.profile,NEW.provider,NEW.model,NEW.model_version,NEW.dimensions,NEW.created_at) IS DISTINCT FROM ROW(OLD.id,OLD.chunk_run_id,OLD.acceptance_id,OLD.profile,OLD.provider,OLD.model,OLD.model_version,OLD.dimensions,OLD.created_at) THEN RAISE EXCEPTION 'Embedding source and completed runs are immutable'; END IF;RETURN NEW;
      END $function$`;

const protectPolicyMetadata = `CREATE OR REPLACE FUNCTION underwriting.protect_policy_metadata()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
 IF TG_OP='DELETE' OR (OLD.status='READY' AND NOT EXISTS (SELECT 1 FROM underwriting.policy_versions p WHERE p.id=OLD.policy_version_id AND p.status='correction_requested')) OR
 ROW(NEW.id,NEW.document_id,NEW.policy_version_id,NEW.extraction_id,NEW.metadata_version,NEW.source_sha256,NEW.created_at) IS DISTINCT FROM ROW(OLD.id,OLD.document_id,OLD.policy_version_id,OLD.extraction_id,OLD.metadata_version,OLD.source_sha256,OLD.created_at) OR
 (OLD.extracted IS NOT NULL AND NEW.extracted IS DISTINCT FROM OLD.extracted) OR (OLD.llm_attempted AND NOT NEW.llm_attempted) OR NEW.revision<OLD.revision
 THEN RAISE EXCEPTION 'Metadata source and extracted evidence are immutable'; END IF;
 RETURN NEW;
END $function$`;

const protectPolicyVersion = `CREATE OR REPLACE FUNCTION underwriting.protect_policy_version()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'policy history is retained'; END IF;
 IF OLD.status IN ('draft','correction_requested') AND NEW.status='draft' AND
 (to_jsonb(NEW)-ARRAY['title','policy_key','version','product_code','product_codes','status']) IS NOT DISTINCT FROM (to_jsonb(OLD)-ARRAY['title','policy_key','version','product_code','product_codes','status']) AND EXISTS (
 SELECT 1 FROM underwriting.policy_metadata m JOIN underwriting.documents d ON d.id=m.document_id
 WHERE m.policy_version_id=NEW.id AND m.status='READY' AND d.upload_first
 AND NEW.product_codes=ARRAY(SELECT DISTINCT btrim(code) FROM regexp_split_to_table(m.values->>'loanProduct', '[,;\\n]') code WHERE btrim(code)<>'' ORDER BY btrim(code)) AND NEW.title=m.values->>'title' AND NEW.policy_key=m.values->>'policyReference' AND NEW.version=m.values->>'version' AND NEW.product_code=m.values->>'loanProduct'
 ) THEN RETURN NEW; END IF;
 IF (to_jsonb(NEW)-ARRAY['status','effective_from','effective_to','approved_by','approved_at','retired_at','supersedes_version_id']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','effective_from','effective_to','approved_by','approved_at','retired_at','supersedes_version_id']) THEN RAISE EXCEPTION 'policy source is immutable'; END IF;
 IF OLD.status='draft' AND NEW.status='approved' THEN
   IF NEW.approved_by IS NULL OR (NEW.approved_by=NEW.created_by AND NOT (NEW.approved_by='local-workbench-operator' AND COALESCE(current_setting('app.policy_approval_mode',true),'independent')='shared_operator')) OR NEW.approved_at IS NULL OR NEW.effective_from IS NULL OR NEW.retired_at IS NOT NULL THEN RAISE EXCEPTION 'policy review required'; END IF;
   PERFORM pg_advisory_xact_lock(hashtextextended('policy:'||NEW.policy_key,0));
   IF NEW.supersedes_version_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM underwriting.policy_versions previous WHERE previous.id=NEW.supersedes_version_id AND previous.policy_key=NEW.policy_key AND COALESCE(NULLIF(previous.product_codes,'{}'::text[]),ARRAY[previous.product_code]) && COALESCE(NULLIF(NEW.product_codes,'{}'::text[]),ARRAY[NEW.product_code]) AND previous.status='approved' AND previous.effective_from<NEW.effective_from) THEN RAISE EXCEPTION 'invalid policy replacement'; END IF;
   IF EXISTS (SELECT 1 FROM underwriting.policy_versions other WHERE other.id<>NEW.id AND other.policy_key=NEW.policy_key AND COALESCE(NULLIF(other.product_codes,'{}'::text[]),ARRAY[other.product_code]) && COALESCE(NULLIF(NEW.product_codes,'{}'::text[]),ARRAY[NEW.product_code]) AND other.status='approved' AND other.effective_from>=NEW.effective_from) THEN RAISE EXCEPTION 'conflicting policy effective periods'; END IF;
 ELSIF OLD.status='approved' AND NEW.status='retired' THEN
   IF NEW.retired_at IS NULL OR (to_jsonb(NEW)-ARRAY['status','retired_at']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','retired_at']) THEN RAISE EXCEPTION 'policy approval history is immutable'; END IF;
 ELSIF (OLD.status='draft' AND NEW.status IN ('correction_requested','rejected')) OR (OLD.status='correction_requested' AND NEW.status='rejected') THEN
   IF (to_jsonb(NEW)-'status') IS DISTINCT FROM (to_jsonb(OLD)-'status') THEN RAISE EXCEPTION 'policy source is immutable'; END IF;
 ELSE RAISE EXCEPTION 'invalid policy lifecycle'; END IF;
 RETURN NEW;
END $function$`;

export class RemoveTenancy1797598164736 implements MigrationInterface {
  name = "RemoveTenancy1797598164736";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$
      DECLARE policy_row record;
      BEGIN
        FOR policy_row IN
          SELECT tablename, policyname
          FROM pg_policies
          WHERE schemaname = 'underwriting'
        LOOP
          EXECUTE format(
            'DROP POLICY %I ON underwriting.%I',
            policy_row.policyname,
            policy_row.tablename
          );
        END LOOP;
      END $$;
    `);
    for (const table of tables) {
      await queryRunner.query(
        `ALTER TABLE underwriting."${table}" NO FORCE ROW LEVEL SECURITY`,
      );
      await queryRunner.query(
        `ALTER TABLE underwriting."${table}" DISABLE ROW LEVEL SECURITY`,
      );
    }
    await queryRunner.query(`
      DO $$
      DECLARE constraint_row record;
      BEGIN
        FOR constraint_row IN
          SELECT c.relname AS table_name, con.conname AS constraint_name
          FROM pg_constraint con
          JOIN pg_class c ON c.oid = con.conrelid
          JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'underwriting'
            AND c.relname NOT IN ('organizations', 'memberships')
            AND con.contype = 'f'
            AND pg_get_constraintdef(con.oid) ILIKE '%organization_id%'
        LOOP
          EXECUTE format(
            'ALTER TABLE underwriting.%I DROP CONSTRAINT %I',
            constraint_row.table_name,
            constraint_row.constraint_name
          );
        END LOOP;
      END $$;
    `);
    await queryRunner.query(`DROP TABLE underwriting."memberships"`);
    await queryRunner.query(`DROP TABLE underwriting."organizations"`);
    await queryRunner.query(`
      DO $$
      DECLARE constraint_row record;
      BEGIN
        FOR constraint_row IN
          SELECT c.relname AS table_name, con.conname AS constraint_name
          FROM pg_constraint con
          JOIN pg_class c ON c.oid = con.conrelid
          JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'underwriting'
            AND con.contype <> 'f'
            AND pg_get_constraintdef(con.oid) ILIKE '%organization_id%'
        LOOP
          EXECUTE format(
            'ALTER TABLE underwriting.%I DROP CONSTRAINT %I',
            constraint_row.table_name,
            constraint_row.constraint_name
          );
        END LOOP;
      END $$;
    `);
    await queryRunner.query(`
      DO $$
      DECLARE index_row record;
      BEGIN
        FOR index_row IN
          SELECT indexname
          FROM pg_indexes
          WHERE schemaname = 'underwriting'
            AND indexdef ILIKE '%organization_id%'
        LOOP
          EXECUTE format('DROP INDEX underwriting.%I', index_row.indexname);
        END LOOP;
      END $$;
    `);
    for (const table of tenantOwnedTables) {
      await queryRunner.query(
        `ALTER TABLE underwriting."${table}" DROP COLUMN "organization_id"`,
      );
    }
    const primaryKeys: [string, string[]][] = [
      ["applications", ["id"]],
      ["assessment_reports", ["id"]],
      ["assessment_runs", ["id"]],
      ["audit_events", ["id"]],
      ["borrower_extractions", ["id"]],
      ["document_processing", ["document_id"]],
      ["document_progress_stages", ["document_id", "stage"]],
      ["document_removals", ["document_id"]],
      ["documents", ["id"]],
      ["financial_metric_runs", ["id"]],
      ["policy_chunk_acceptances", ["id"]],
      ["policy_chunk_runs", ["id"]],
      ["policy_chunks", ["id"]],
      ["policy_document_chunks", ["id"]],
      ["policy_embedding_runs", ["id"]],
      ["policy_extractions", ["id"]],
      ["policy_metadata", ["id"]],
      ["policy_rule_evaluations", ["id"]],
      ["policy_rule_sets", ["id"]],
      ["policy_vectors", ["id"]],
      ["policy_versions", ["id"]],
      ["review_events", ["id"]],
    ];
    for (const [table, columns] of primaryKeys) {
      await queryRunner.query(
        `ALTER TABLE underwriting."${table}" ADD CONSTRAINT "${table}_pkey" PRIMARY KEY (${columns.map((column) => `"${column}"`).join(", ")})`,
      );
    }
    const uniques: [string, string, string[]][] = [
      [
        "applications",
        "applications_created_by_request_key_key",
        ["created_by", "request_key"],
      ],
      [
        "assessment_reports",
        "assessment_report_version",
        ["assessment_id", "version"],
      ],
      [
        "borrower_extractions",
        "borrower_extraction_source",
        ["document_id", "pipeline_version"],
      ],
      [
        "document_processing",
        "document_processing_policy_version_id_key",
        ["policy_version_id"],
      ],
      [
        "documents",
        "documents_created_by_request_key_key",
        ["created_by", "request_key"],
      ],
      ["policy_chunk_acceptances", "accepted_chunk_run", ["chunk_run_id"]],
      ["policy_chunk_acceptances", "acceptance_source", ["id", "chunk_run_id"]],
      [
        "policy_chunk_runs",
        "chunk_run_source_version",
        ["extraction_id", "chunking_version"],
      ],
      [
        "policy_document_chunks",
        "document_chunk_order",
        ["run_id", "chunk_index"],
      ],
      ["policy_document_chunks", "chunk_vector_source", ["id", "run_id"]],
      [
        "policy_embedding_runs",
        "embedding_profile_source",
        ["chunk_run_id", "profile"],
      ],
      [
        "policy_embedding_runs",
        "embedding_vector_source",
        ["id", "chunk_run_id", "dimensions"],
      ],
      [
        "policy_extractions",
        "policy_extractions_document_id_pipeline_ver_key",
        ["document_id", "pipeline_version"],
      ],
      [
        "policy_extractions",
        "extraction_chunk_source",
        ["id", "document_id", "policy_version_id"],
      ],
      [
        "policy_metadata",
        "policy_metadata_source",
        ["document_id", "metadata_version"],
      ],
      [
        "policy_rule_sets",
        "rule_set_version",
        ["policy_version_id", "version"],
      ],
      [
        "policy_vectors",
        "embedding_chunk_unique",
        ["embedding_run_id", "chunk_id"],
      ],
      [
        "policy_versions",
        "policy_versions_policy_key_version_key",
        ["policy_key", "version"],
      ],
      ["review_events", "review_revision", ["assessment_id", "revision"]],
    ];
    for (const [table, name, columns] of uniques) {
      await queryRunner.query(
        `ALTER TABLE underwriting."${table}" ADD CONSTRAINT "${name}" UNIQUE (${columns.map((column) => `"${column}"`).join(", ")})`,
      );
    }
    const indexes = [
      `CREATE INDEX applications_recent ON underwriting.applications USING btree (created_at DESC, id)`,
      `CREATE INDEX audit_recent ON underwriting.audit_events USING btree (recorded_at DESC, id)`,
      `CREATE INDEX document_listing ON underwriting.documents USING btree (kind, application_id, id)`,
      `CREATE UNIQUE INDEX document_duplicates ON underwriting.documents USING btree (kind, COALESCE(application_id, '00000000-0000-0000-0000-000000000000'::uuid), document_type, COALESCE(policy_key, ''::text), COALESCE(policy_version, ''::text), COALESCE(product_code, ''::text), sha256)`,
      `CREATE INDEX chunk_runs_document ON underwriting.policy_chunk_runs USING btree (document_id, created_at)`,
      `CREATE INDEX policy_version_filters ON underwriting.policy_versions USING btree (product_code, status, effective_from)`,
      `CREATE INDEX policy_chunks_version ON underwriting.policy_chunks USING btree (policy_version_id, embedding_revision)`,
      `CREATE UNIQUE INDEX one_active_policy_rule_set ON underwriting.policy_rule_sets USING btree (policy_version_id) WHERE (status = 'active'::text)`,
    ];
    for (const index of indexes) await queryRunner.query(index);
    const foreignKeys = [
      `ALTER TABLE underwriting.assessment_reports ADD CONSTRAINT assessment_reports_assessment_id_fkey FOREIGN KEY (assessment_id) REFERENCES underwriting.assessment_runs(id) ON DELETE NO ACTION ON UPDATE NO ACTION`,
      `ALTER TABLE underwriting.assessment_reports ADD CONSTRAINT assessment_reports_review_event_id_fkey FOREIGN KEY (review_event_id) REFERENCES underwriting.review_events(id) ON DELETE NO ACTION ON UPDATE NO ACTION`,
      `ALTER TABLE underwriting.assessment_runs ADD CONSTRAINT assessment_runs_application_id_fkey FOREIGN KEY (application_id) REFERENCES underwriting.applications(id) ON DELETE NO ACTION ON UPDATE NO ACTION`,
      `ALTER TABLE underwriting.assessment_runs ADD CONSTRAINT assessment_runs_policy_version_id_fkey FOREIGN KEY (policy_version_id) REFERENCES underwriting.policy_versions(id) ON DELETE NO ACTION ON UPDATE NO ACTION`,
      `ALTER TABLE underwriting.borrower_extractions ADD CONSTRAINT borrower_extractions_document_id_fkey FOREIGN KEY (document_id) REFERENCES underwriting.documents(id) ON DELETE NO ACTION ON UPDATE NO ACTION`,
      `ALTER TABLE underwriting.document_processing ADD CONSTRAINT document_processing_document_id_fkey FOREIGN KEY (document_id) REFERENCES underwriting.documents(id) ON DELETE NO ACTION ON UPDATE NO ACTION`,
      `ALTER TABLE underwriting.document_processing ADD CONSTRAINT document_processing_policy_version_id_fkey FOREIGN KEY (policy_version_id) REFERENCES underwriting.policy_versions(id) ON DELETE NO ACTION ON UPDATE NO ACTION`,
      `ALTER TABLE underwriting.document_progress_stages ADD CONSTRAINT document_progress_stages_document_fkey FOREIGN KEY (document_id) REFERENCES underwriting.documents(id) ON DELETE NO ACTION ON UPDATE NO ACTION`,
      `ALTER TABLE underwriting.document_removals ADD CONSTRAINT document_removals_document_id_fkey FOREIGN KEY (document_id) REFERENCES underwriting.documents(id) ON DELETE NO ACTION ON UPDATE NO ACTION`,
      `ALTER TABLE underwriting.documents ADD CONSTRAINT documents_application_id_fkey FOREIGN KEY (application_id) REFERENCES underwriting.applications(id) ON DELETE NO ACTION ON UPDATE NO ACTION`,
      `ALTER TABLE underwriting.financial_metric_runs ADD CONSTRAINT financial_metric_runs_application_id_fkey FOREIGN KEY (application_id) REFERENCES underwriting.applications(id) ON DELETE NO ACTION ON UPDATE NO ACTION`,
      `ALTER TABLE underwriting.policy_chunk_acceptances ADD CONSTRAINT policy_chunk_acceptances_chunk_run_id_fkey FOREIGN KEY (chunk_run_id) REFERENCES underwriting.policy_chunk_runs(id) ON DELETE NO ACTION ON UPDATE NO ACTION`,
      `ALTER TABLE underwriting.policy_chunk_runs ADD CONSTRAINT chunk_run_extraction_source_fkey FOREIGN KEY (extraction_id, document_id, policy_version_id) REFERENCES underwriting.policy_extractions(id, document_id, policy_version_id) ON DELETE NO ACTION ON UPDATE NO ACTION`,
      `ALTER TABLE underwriting.policy_chunks ADD CONSTRAINT policy_chunks_policy_version_id_fkey FOREIGN KEY (policy_version_id) REFERENCES underwriting.policy_versions(id) ON DELETE NO ACTION ON UPDATE NO ACTION`,
      `ALTER TABLE underwriting.policy_document_chunks ADD CONSTRAINT policy_document_chunks_run_id_fkey FOREIGN KEY (run_id) REFERENCES underwriting.policy_chunk_runs(id) ON DELETE NO ACTION ON UPDATE NO ACTION`,
      `ALTER TABLE underwriting.policy_embedding_runs ADD CONSTRAINT policy_embedding_runs_acceptance_source_fkey FOREIGN KEY (acceptance_id, chunk_run_id) REFERENCES underwriting.policy_chunk_acceptances(id, chunk_run_id) ON DELETE NO ACTION ON UPDATE NO ACTION`,
      `ALTER TABLE underwriting.policy_extractions ADD CONSTRAINT policy_extractions_document_id_fkey FOREIGN KEY (document_id) REFERENCES underwriting.documents(id) ON DELETE NO ACTION ON UPDATE NO ACTION`,
      `ALTER TABLE underwriting.policy_extractions ADD CONSTRAINT policy_extractions_policy_version_id_fkey FOREIGN KEY (policy_version_id) REFERENCES underwriting.policy_versions(id) ON DELETE NO ACTION ON UPDATE NO ACTION`,
      `ALTER TABLE underwriting.policy_metadata ADD CONSTRAINT policy_metadata_extraction_source_fkey FOREIGN KEY (extraction_id, document_id, policy_version_id) REFERENCES underwriting.policy_extractions(id, document_id, policy_version_id) ON DELETE NO ACTION ON UPDATE NO ACTION`,
      `ALTER TABLE underwriting.policy_rule_evaluations ADD CONSTRAINT policy_rule_evaluations_assessment_id_fkey FOREIGN KEY (assessment_id) REFERENCES underwriting.assessment_runs(id) ON DELETE NO ACTION ON UPDATE NO ACTION`,
      `ALTER TABLE underwriting.policy_rule_evaluations ADD CONSTRAINT policy_rule_evaluations_rule_set_id_fkey FOREIGN KEY (rule_set_id) REFERENCES underwriting.policy_rule_sets(id) ON DELETE NO ACTION ON UPDATE NO ACTION`,
      `ALTER TABLE underwriting.policy_rule_sets ADD CONSTRAINT policy_rule_sets_policy_version_id_fkey FOREIGN KEY (policy_version_id) REFERENCES underwriting.policy_versions(id) ON DELETE NO ACTION ON UPDATE NO ACTION`,
      `ALTER TABLE underwriting.policy_vectors ADD CONSTRAINT policy_vectors_embedding_source_fkey FOREIGN KEY (embedding_run_id, chunk_run_id, dimensions) REFERENCES underwriting.policy_embedding_runs(id, chunk_run_id, dimensions) ON DELETE NO ACTION ON UPDATE NO ACTION`,
      `ALTER TABLE underwriting.policy_vectors ADD CONSTRAINT policy_vectors_chunk_source_fkey FOREIGN KEY (chunk_id, chunk_run_id) REFERENCES underwriting.policy_document_chunks(id, run_id) ON DELETE NO ACTION ON UPDATE NO ACTION`,
      `ALTER TABLE underwriting.policy_versions ADD CONSTRAINT policy_version_replacement_fk FOREIGN KEY (supersedes_version_id) REFERENCES underwriting.policy_versions(id) ON DELETE NO ACTION ON UPDATE NO ACTION`,
      `ALTER TABLE underwriting.review_events ADD CONSTRAINT review_events_assessment_id_fkey FOREIGN KEY (assessment_id) REFERENCES underwriting.assessment_runs(id) ON DELETE NO ACTION ON UPDATE NO ACTION`,
    ];
    for (const foreignKey of foreignKeys) await queryRunner.query(foreignKey);
    for (const fn of [
      protectDocument,
      protectPolicyExtraction,
      protectChunkRun,
      protectEmbeddingRun,
      protectPolicyMetadata,
      protectPolicyVersion,
    ])
      await queryRunner.query(fn);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    void queryRunner;
    throw new Error(
      "Tenancy removal is irreversible; restore the database from a backup to revert",
    );
  }
}
