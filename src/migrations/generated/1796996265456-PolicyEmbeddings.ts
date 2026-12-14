import { MigrationInterface, QueryRunner } from "typeorm";

export class PolicyEmbeddings1796996265456 implements MigrationInterface {
  name = "PolicyEmbeddings1796996265456";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "underwriting"."policy_chunk_acceptances" ("organization_id" uuid NOT NULL, "id" uuid NOT NULL, "chunk_run_id" uuid NOT NULL, "actor_subject" text NOT NULL, "reason" text NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "acceptance_source" UNIQUE ("organization_id", "id", "chunk_run_id"), CONSTRAINT "accepted_chunk_run" UNIQUE ("organization_id", "chunk_run_id"), CONSTRAINT "PK_ff8983b403b47056166314a138b" PRIMARY KEY ("organization_id", "id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "underwriting"."policy_embedding_runs" ("organization_id" uuid NOT NULL, "id" uuid NOT NULL, "chunk_run_id" uuid NOT NULL, "acceptance_id" uuid NOT NULL, "profile" text NOT NULL, "provider" text NOT NULL, "model" text NOT NULL, "model_version" text NOT NULL, "dimensions" integer NOT NULL, "status" text NOT NULL DEFAULT 'PENDING', "attempt_token" uuid, "error_code" text, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "embedding_vector_source" UNIQUE ("organization_id", "id", "chunk_run_id", "dimensions"), CONSTRAINT "embedding_profile_source" UNIQUE ("organization_id", "chunk_run_id", "profile"), CONSTRAINT "embedding_run_dimensions" CHECK (dimensions BETWEEN 1 AND 4096), CONSTRAINT "embedding_run_status" CHECK (status IN ('PENDING','EMBEDDING','EMBEDDED','FAILED')), CONSTRAINT "PK_fd978945ffe3b6f9d15a41fd1b3" PRIMARY KEY ("organization_id", "id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "underwriting"."policy_vectors" ("organization_id" uuid NOT NULL, "id" uuid NOT NULL, "embedding_run_id" uuid NOT NULL, "chunk_id" uuid NOT NULL, "chunk_run_id" uuid NOT NULL, "dimensions" integer NOT NULL, "embedding" vector NOT NULL, "input_sha256" text NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "embedding_chunk_unique" UNIQUE ("organization_id", "embedding_run_id", "chunk_id"), CONSTRAINT "embedding_vector_dimensions" CHECK (vector_dims(embedding)=dimensions), CONSTRAINT "PK_a0f337a9ab7735f33ec3b649df5" PRIMARY KEY ("organization_id", "id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_document_chunks" ADD CONSTRAINT "chunk_vector_source" UNIQUE ("organization_id", "id", "run_id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_chunk_acceptances" ADD CONSTRAINT "FK_ee9430e63cf509d21eaab3415a9" FOREIGN KEY ("organization_id", "chunk_run_id") REFERENCES "underwriting"."policy_chunk_runs"("organization_id","id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_embedding_runs" ADD CONSTRAINT "FK_e3179a1f8c87c4558263d659f5c" FOREIGN KEY ("organization_id", "acceptance_id", "chunk_run_id") REFERENCES "underwriting"."policy_chunk_acceptances"("organization_id","id","chunk_run_id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_vectors" ADD CONSTRAINT "FK_73a88f780203f5cfb38d89e4fa1" FOREIGN KEY ("organization_id", "chunk_id", "chunk_run_id") REFERENCES "underwriting"."policy_document_chunks"("organization_id","id","run_id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_vectors" ADD CONSTRAINT "FK_8d3722fb02abcd39e5628d7a680" FOREIGN KEY ("organization_id", "embedding_run_id", "chunk_run_id", "dimensions") REFERENCES "underwriting"."policy_embedding_runs"("organization_id","id","chunk_run_id","dimensions") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_vectors" DROP CONSTRAINT "FK_8d3722fb02abcd39e5628d7a680"`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_vectors" DROP CONSTRAINT "FK_73a88f780203f5cfb38d89e4fa1"`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_embedding_runs" DROP CONSTRAINT "FK_e3179a1f8c87c4558263d659f5c"`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_chunk_acceptances" DROP CONSTRAINT "FK_ee9430e63cf509d21eaab3415a9"`,
    );
    await queryRunner.query(
      `ALTER TABLE "underwriting"."policy_document_chunks" DROP CONSTRAINT "chunk_vector_source"`,
    );
    await queryRunner.query(`DROP TABLE "underwriting"."policy_vectors"`);
    await queryRunner.query(
      `DROP TABLE "underwriting"."policy_embedding_runs"`,
    );
    await queryRunner.query(
      `DROP TABLE "underwriting"."policy_chunk_acceptances"`,
    );
  }
}
