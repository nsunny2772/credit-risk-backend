import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  Unique,
} from "typeorm";

import {
  PolicyProcessingStatus,
  PolicyProcessingStep,
} from "@constants/policy-processing.constants";

@Entity("policy_documents")
@Check('"progress_percentage" BETWEEN 0 AND 100')
@Check('"processed_pages" >= 0')
@Unique(["policyId", "version"])
@Unique(["storageBucket", "storageKey"])
@Check('"version" > 0')
@Check('"page_count" IS NULL OR "page_count" > 0')
@Check('char_length("sha256") = 64')
@Check('"file_size" IS NULL OR "file_size" BETWEEN 1 AND 20971520')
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

  @Column({ name: "file_size", type: "integer", nullable: true })
  fileSize: number | null;

  @Column({ name: "uploaded_at", type: "timestamptz", nullable: true })
  uploadedAt: Date | null;

  @Column({
    name: "process_status",
    type: "enum",
    enum: PolicyProcessingStatus,
    enumName: "policy_processing_status",
    nullable: true,
  })
  processStatus: PolicyProcessingStatus | null;

  @Column({
    name: "current_step",
    type: "enum",
    enum: PolicyProcessingStep,
    enumName: "policy_processing_step",
    nullable: true,
  })
  currentStep: PolicyProcessingStep | null;

  @Column({ name: "progress_percentage", type: "integer", default: 0 })
  progressPercentage: number;

  @Column({ name: "processed_pages", type: "integer", default: 0 })
  processedPages: number;

  @Column({
    name: "processing_started_at",
    type: "timestamptz",
    nullable: true,
  })
  processingStartedAt: Date | null;

  @Column({
    name: "processing_completed_at",
    type: "timestamptz",
    nullable: true,
  })
  processingCompletedAt: Date | null;

  @Column({ name: "processing_error", type: "text", nullable: true })
  processingError: string | null;

  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt: Date;
}
