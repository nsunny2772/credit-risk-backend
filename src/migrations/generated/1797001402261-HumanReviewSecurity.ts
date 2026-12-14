import { MigrationInterface, QueryRunner } from "typeorm";

export class HumanReviewSecurity1797001402261 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE underwriting.review_events ENABLE ROW LEVEL SECURITY`,
    );
    await queryRunner.query(
      `ALTER TABLE underwriting.review_events FORCE ROW LEVEL SECURITY`,
    );
    await queryRunner.query(
      `CREATE POLICY review_events_scope ON underwriting.review_events USING (organization_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid) WITH CHECK (organization_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid)`,
    );
    await queryRunner.query(
      `GRANT SELECT,INSERT ON underwriting.review_events TO credit_risk_app`,
    );
    await queryRunner.query(
      `CREATE TRIGGER immutable_review_events BEFORE UPDATE OR DELETE ON underwriting.review_events FOR EACH ROW EXECUTE FUNCTION underwriting.protect_history()`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TRIGGER immutable_review_events ON underwriting.review_events`,
    );
    await queryRunner.query(
      `REVOKE ALL ON underwriting.review_events FROM credit_risk_app`,
    );
    await queryRunner.query(
      `DROP POLICY review_events_scope ON underwriting.review_events`,
    );
    await queryRunner.query(
      `ALTER TABLE underwriting.review_events DISABLE ROW LEVEL SECURITY`,
    );
  }
}
