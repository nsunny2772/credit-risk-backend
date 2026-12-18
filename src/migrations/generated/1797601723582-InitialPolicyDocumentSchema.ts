import { MigrationInterface, QueryRunner } from "typeorm";

export class InitialPolicyDocumentSchema1797601723582 implements MigrationInterface {
  name = "InitialPolicyDocumentSchema1797601723582";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "policy_documents" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "policy_id" uuid NOT NULL, "title" text NOT NULL, "version" integer NOT NULL, "original_name" text NOT NULL, "storage_bucket" text NOT NULL, "storage_key" text NOT NULL, "sha256" character varying(64) NOT NULL, "page_count" integer, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_48cb9950d57e97f00874ebb853e" UNIQUE ("storage_bucket", "storage_key"), CONSTRAINT "UQ_fbec9b0ffa5e79aa5625a75b381" UNIQUE ("policy_id", "version"), CONSTRAINT "CHK_d756d178a2f53d1bba4c7116f2" CHECK (char_length("sha256") = 64), CONSTRAINT "CHK_56168036133cf3c4c8242b2e89" CHECK ("page_count" IS NULL OR "page_count" > 0), CONSTRAINT "CHK_93a5a303ac2f9dfde468595fd1" CHECK ("version" > 0), CONSTRAINT "PK_1b216a28d5d763f95b4c9f2e6db" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."policy_processing_status" AS ENUM('pending', 'processing', 'completed', 'failed')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."policy_processing_step" AS ENUM('validation', 'inspection', 'extraction', 'chunking', 'embedding', 'index_verification', 'publishing')`,
    );
    await queryRunner.query(
      `CREATE TABLE "policy_processing_runs" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "policy_document_id" uuid NOT NULL, "status" "public"."policy_processing_status" NOT NULL DEFAULT 'pending', "current_step" "public"."policy_processing_step", "progress_percentage" integer NOT NULL DEFAULT '0', "processed_pages" integer NOT NULL DEFAULT '0', "total_pages" integer, "started_at" TIMESTAMP WITH TIME ZONE, "error_message" text, "completed_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "CHK_6c883ce6d1e713c664cd3d7e31" CHECK ("total_pages" IS NULL OR "total_pages" > 0), CONSTRAINT "CHK_76dfc244043ae3ab2b4f65dd7c" CHECK ("processed_pages" >= 0 AND ("total_pages" IS NULL OR "processed_pages" <= "total_pages")), CONSTRAINT "CHK_f9608e3874a17abf86890e242d" CHECK ("progress_percentage" BETWEEN 0 AND 100), CONSTRAINT "PK_e41f1959a75c63d553dcc693deb" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "policy_processing_runs" ADD CONSTRAINT "FK_b62889dcd31a02cbeaf4a59efd3" FOREIGN KEY ("policy_document_id") REFERENCES "policy_documents"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "policy_processing_runs" DROP CONSTRAINT "FK_b62889dcd31a02cbeaf4a59efd3"`,
    );
    await queryRunner.query(`DROP TABLE "policy_processing_runs"`);
    await queryRunner.query(`DROP TYPE "public"."policy_processing_step"`);
    await queryRunner.query(`DROP TYPE "public"."policy_processing_status"`);
    await queryRunner.query(`DROP TABLE "policy_documents"`);
  }
}
