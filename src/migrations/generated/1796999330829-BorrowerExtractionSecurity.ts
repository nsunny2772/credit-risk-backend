import { MigrationInterface, QueryRunner } from "typeorm";

export class BorrowerExtractionSecurity1796999330829 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE underwriting.borrower_extractions ENABLE ROW LEVEL SECURITY`,
    );
    await queryRunner.query(
      `ALTER TABLE underwriting.borrower_extractions FORCE ROW LEVEL SECURITY`,
    );
    await queryRunner.query(
      `CREATE POLICY borrower_extraction_tenant ON underwriting.borrower_extractions USING (organization_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid) WITH CHECK (organization_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid)`,
    );
    await queryRunner.query(
      `GRANT SELECT,INSERT ON underwriting.borrower_extractions TO credit_risk_app`,
    );
    await queryRunner.query(
      `GRANT UPDATE(status,attempt_token,textract_job_id,next_token,get_calls,captured,raw_parts,normalized,error_code,updated_at) ON underwriting.borrower_extractions TO credit_risk_app`,
    );
    await queryRunner.query(`CREATE FUNCTION underwriting.protect_borrower_extraction() RETURNS trigger LANGUAGE plpgsql AS $body$
 BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'borrower extraction history is retained'; END IF;
 IF OLD.status='REVIEW_REQUIRED' OR
 (to_jsonb(NEW)-ARRAY['status','attempt_token','textract_job_id','next_token','get_calls','captured','raw_parts','normalized','error_code','updated_at']) IS DISTINCT FROM
 (to_jsonb(OLD)-ARRAY['status','attempt_token','textract_job_id','next_token','get_calls','captured','raw_parts','normalized','error_code','updated_at'])
 OR (OLD.textract_job_id IS NOT NULL AND OLD.textract_job_id IS DISTINCT FROM NEW.textract_job_id)
 OR NEW.get_calls<OLD.get_calls OR (OLD.captured AND NOT NEW.captured)
 OR jsonb_array_length(NEW.raw_parts)<jsonb_array_length(OLD.raw_parts)
 THEN RAISE EXCEPTION 'immutable borrower extraction source'; END IF;
 RETURN NEW;
 END $body$`);
    await queryRunner.query(
      `CREATE TRIGGER protect_borrower_extraction BEFORE UPDATE OR DELETE ON underwriting.borrower_extractions FOR EACH ROW EXECUTE FUNCTION underwriting.protect_borrower_extraction()`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TRIGGER protect_borrower_extraction ON underwriting.borrower_extractions`,
    );
    await queryRunner.query(
      `DROP FUNCTION underwriting.protect_borrower_extraction()`,
    );
    await queryRunner.query(
      `REVOKE ALL ON underwriting.borrower_extractions FROM credit_risk_app`,
    );
    await queryRunner.query(
      `DROP POLICY borrower_extraction_tenant ON underwriting.borrower_extractions`,
    );
    await queryRunner.query(
      `ALTER TABLE underwriting.borrower_extractions DISABLE ROW LEVEL SECURITY`,
    );
  }
}
