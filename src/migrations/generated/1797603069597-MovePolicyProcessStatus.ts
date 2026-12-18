import { MigrationInterface, QueryRunner } from "typeorm";

export class MovePolicyProcessStatus1797603069597 implements MigrationInterface {
  name = "MovePolicyProcessStatus1797603069597";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "policy_documents" ADD "process_status" "public"."policy_processing_status"`,
    );
    await queryRunner.query(
      `ALTER TABLE "policy_documents" ADD "current_step" "public"."policy_processing_step"`,
    );
    await queryRunner.query(
      `ALTER TABLE "policy_documents" ADD "progress_percentage" integer NOT NULL DEFAULT '0'`,
    );
    await queryRunner.query(
      `ALTER TABLE "policy_documents" ADD "processed_pages" integer NOT NULL DEFAULT '0'`,
    );
    await queryRunner.query(
      `ALTER TABLE "policy_documents" ADD "processing_started_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TABLE "policy_documents" ADD "processing_completed_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TABLE "policy_documents" ADD "processing_error" text`,
    );
    await queryRunner.query(
      `ALTER TABLE "policy_documents" ADD CONSTRAINT "CHK_1357b79217033cfa01b6e688d8" CHECK ("processed_pages" >= 0)`,
    );
    await queryRunner.query(
      `ALTER TABLE "policy_documents" ADD CONSTRAINT "CHK_5ca0042f060ac98ab95f06279e" CHECK ("progress_percentage" BETWEEN 0 AND 100)`,
    );
    await queryRunner.query(`DO $$ BEGIN
          IF EXISTS (SELECT 1 FROM "policy_processing_runs" GROUP BY "policy_document_id" HAVING count(*) > 1) THEN
            RAISE EXCEPTION 'Multiple processing runs exist for a policy document; resolve history before migration';
          END IF;
        END $$`);
    await queryRunner.query(`UPDATE "policy_documents" AS d SET
          "process_status" = r."status", "current_step" = r."current_step",
          "progress_percentage" = r."progress_percentage", "processed_pages" = r."processed_pages",
          "processing_started_at" = r."started_at", "processing_completed_at" = r."completed_at",
          "processing_error" = r."error_message"
          FROM "policy_processing_runs" AS r WHERE d."id" = r."policy_document_id"`);
    await queryRunner.query(`DROP TABLE "policy_processing_runs"`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE "policy_processing_runs" (
          "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
          "policy_document_id" uuid NOT NULL,
          "status" "public"."policy_processing_status" NOT NULL DEFAULT 'pending',
          "current_step" "public"."policy_processing_step",
          "progress_percentage" integer NOT NULL DEFAULT 0,
          "processed_pages" integer NOT NULL DEFAULT 0,
          "started_at" TIMESTAMP WITH TIME ZONE,
          "error_message" text,
          "completed_at" TIMESTAMP WITH TIME ZONE,
          "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
          CONSTRAINT "PK_e41f1959a75c63d553dcc693deb" PRIMARY KEY ("id"),
          CONSTRAINT "CHK_2f1cc62586b6b1585ea0a2e639" CHECK ("processed_pages" >= 0),
          CONSTRAINT "CHK_f9608e3874a17abf86890e242d" CHECK ("progress_percentage" BETWEEN 0 AND 100)
        )`);
    await queryRunner.query(`INSERT INTO "policy_processing_runs"
          ("policy_document_id", "status", "current_step", "progress_percentage", "processed_pages",
           "started_at", "error_message", "completed_at", "created_at")
          SELECT "id", "process_status", "current_step", "progress_percentage", "processed_pages",
           "processing_started_at", "processing_error", "processing_completed_at", COALESCE("uploaded_at", "created_at")
          FROM "policy_documents" WHERE "process_status" IS NOT NULL`);
    await queryRunner.query(`ALTER TABLE "policy_processing_runs" ADD CONSTRAINT "FK_b62889dcd31a02cbeaf4a59efd3"
          FOREIGN KEY ("policy_document_id") REFERENCES "policy_documents"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
    await queryRunner.query(
      `ALTER TABLE "policy_documents" DROP CONSTRAINT "CHK_5ca0042f060ac98ab95f06279e"`,
    );
    await queryRunner.query(
      `ALTER TABLE "policy_documents" DROP CONSTRAINT "CHK_1357b79217033cfa01b6e688d8"`,
    );
    await queryRunner.query(
      `ALTER TABLE "policy_documents" DROP COLUMN "processing_error"`,
    );
    await queryRunner.query(
      `ALTER TABLE "policy_documents" DROP COLUMN "processing_completed_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "policy_documents" DROP COLUMN "processing_started_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "policy_documents" DROP COLUMN "processed_pages"`,
    );
    await queryRunner.query(
      `ALTER TABLE "policy_documents" DROP COLUMN "progress_percentage"`,
    );
    await queryRunner.query(
      `ALTER TABLE "policy_documents" DROP COLUMN "current_step"`,
    );
    await queryRunner.query(
      `ALTER TABLE "policy_documents" DROP COLUMN "process_status"`,
    );
  }
}
