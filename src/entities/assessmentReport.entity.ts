import { Entity, Column, PrimaryColumn, ForeignKey, Unique } from "typeorm";

import { UnderwritingAssessmentEntity } from "@src/entities/underwritingAssessment.entity";
import { ReviewEventEntity } from "@src/entities/reviewEvent.entity";
import type { ReportSnapshot } from "@src/types/report.types";
import { ReportStatus } from "@constants/report.constants";

@Entity({ name: "assessment_reports", schema: "underwriting" })
@ForeignKey(
  () => UnderwritingAssessmentEntity,
  ["organizationId", "assessmentId"],
  ["organizationId", "id"],
)
@ForeignKey(
  () => ReviewEventEntity,
  ["organizationId", "reviewEventId"],
  ["organizationId", "id"],
)
@Unique("assessment_report_version", [
  "organizationId",
  "assessmentId",
  "version",
])
export class AssessmentReportEntity {
  @PrimaryColumn({ type: "uuid", name: "organization_id" })
  organizationId: string;
  @PrimaryColumn({ type: "uuid" }) id: string;
  @Column({ type: "uuid", name: "application_id" }) applicationId: string;
  @Column({ type: "uuid", name: "assessment_id" }) assessmentId: string;
  @Column({ type: "uuid", name: "review_event_id" }) reviewEventId: string;
  @Column({ type: "integer" }) version: number;
  @Column({ type: "jsonb" }) snapshot: ReportSnapshot;
  @Column({ type: "text", name: "object_key" }) objectKey: string;
  @Column({ type: "text", name: "storage_namespace" }) storageNamespace: string;
  @Column({ type: "text", default: ReportStatus.PENDING }) status: ReportStatus;
  @Column({ type: "text", nullable: true }) sha256: string | null;
  @Column({ type: "text", name: "created_by" }) createdBy: string;
  @Column({ type: "timestamptz", name: "created_at", default: () => "now()" })
  createdAt: Date;
}
