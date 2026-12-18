import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  Unique,
} from "typeorm";

@Entity("policy_documents")
@Unique(["policyId", "version"])
@Unique(["storageBucket", "storageKey"])
@Check('"version" > 0')
@Check('"page_count" IS NULL OR "page_count" > 0')
@Check('char_length("sha256") = 64')
export class PolicyDocument {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ name: "policy_id", type: "uuid" })
  policyId: string;

  @Column({ type: "text" })
  title: string;

  @Column({ type: "integer" })
  version: number;

  @Column({ name: "original_name", type: "text" })
  originalName: string;

  @Column({ name: "storage_bucket", type: "text" })
  storageBucket: string;

  @Column({ name: "storage_key", type: "text" })
  storageKey: string;

  @Column({ type: "varchar", length: 64 })
  sha256: string;

  @Column({ name: "page_count", type: "integer", nullable: true })
  pageCount: number | null;

  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt: Date;
}
