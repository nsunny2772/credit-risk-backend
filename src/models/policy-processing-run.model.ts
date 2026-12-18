import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from "typeorm";

import { PolicyProcessingStatus, PolicyProcessingStep } from "@constants/policy-processing.constants";
import { PolicyDocument } from "@models/policy-document.model";

@Entity("policy_processing_runs")
@Check('"progress_percentage" BETWEEN 0 AND 100')
@Check('"processed_pages" >= 0')
export class PolicyProcessingRun {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ name: "policy_document_id", type: "uuid" })
  policyDocumentId: string;

  @ManyToOne(() => PolicyDocument, { nullable: false, onDelete: "CASCADE" })
  @JoinColumn({ name: "policy_document_id" })
  policyDocument: PolicyDocument;

  @Column({
    type: "enum",
    enum: PolicyProcessingStatus,
    enumName: "policy_processing_status",
    default: PolicyProcessingStatus.PENDING,
  })
  status: PolicyProcessingStatus;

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

  @Column({ name: "started_at", type: "timestamptz", nullable: true })
  startedAt: Date | null;

  @Column({ name: "error_message", type: "text", nullable: true })
  errorMessage: string | null;

  @Column({ name: "completed_at", type: "timestamptz", nullable: true })
  completedAt: Date | null;

  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt: Date;
}
