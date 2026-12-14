import { Entity, Column, PrimaryColumn, ForeignKey, Check } from "typeorm";

import { ApplicationEntity } from "@src/entities/application.entity";
import { PolicyVersionEntity } from "@src/entities/policyVersion.entity";
import type { UnderwritingAgents } from "@src/types/underwriting-assessment.types";
import { UnderwritingAssessmentStatus } from "@constants/underwriting-assessment.constants";

@Entity({ name: "assessment_runs", schema: "underwriting" })
@ForeignKey(
  () => ApplicationEntity,
  ["organizationId", "applicationId"],
  ["organizationId", "id"],
)
@ForeignKey(
  () => PolicyVersionEntity,
  ["organizationId", "policyVersionId"],
  ["organizationId", "id"],
)
@Check(
  "assessment_run_status",
  "status IN ('queued','running','completed','partial_failure')",
)
export class UnderwritingAssessmentEntity {
  @PrimaryColumn({ type: "uuid", name: "organization_id" })
  organizationId: string;
  @PrimaryColumn({ type: "uuid" }) id: string;
  @Column({ type: "uuid", name: "application_id" }) applicationId: string;
  @Column({ type: "integer", name: "application_revision" })
  applicationRevision: number;
  @Column({ type: "uuid", name: "policy_version_id" }) policyVersionId: string;
  @Column({ type: "date", name: "assessment_date" }) assessmentDate: string;
  @Column({ type: "uuid", name: "metric_run_id", nullable: true }) metricRunId:
    string | null;
  @Column({ type: "text", name: "requested_by" }) requestedBy: string;
  @Column({ type: "text", name: "request_hash" }) requestHash: string;
  @Column({ type: "text" }) model: string;
  @Column({ type: "jsonb" }) agents: UnderwritingAgents;
  @Column({ type: "text", default: UnderwritingAssessmentStatus.QUEUED })
  status: UnderwritingAssessmentStatus;
  @Column({ type: "uuid", name: "previous_assessment_id", nullable: true })
  previousAssessmentId: string | null;
  @Column({ type: "timestamptz", name: "created_at", default: () => "now()" })
  createdAt: Date;
  @Column({ type: "timestamptz", name: "updated_at", default: () => "now()" })
  updatedAt: Date;
}
