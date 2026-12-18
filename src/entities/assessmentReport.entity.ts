import { Entity, Column, PrimaryColumn, ForeignKey, Unique } from "typeorm";

import { UnderwritingAssessmentEntity } from "@src/entities/underwritingAssessment.entity";
import { ReviewEventEntity } from "@src/entities/reviewEvent.entity";
import type { ReportSnapshot } from "@src/types/report.types";
import { ReportStatus } from "@constants/report.constants";

@Entity({ name: "assessment_reports", schema: "underwriting" })
@ForeignKey(() => UnderwritingAssessmentEntity, ["assessmentId"], ["id"], {
  name: "assessment_reports_assessment_id_fkey",
})
@ForeignKey(() => ReviewEventEntity, ["reviewEventId"], ["id"], {
  name: "assessment_reports_review_event_id_fkey",
})
@Unique("assessment_report_version", ["assessmentId", "version"])
export class AssessmentReportEntity {
  @PrimaryColumn({
    type: "uuid",
    primaryKeyConstraintName: "assessment_reports_pkey",
  })
  id: string;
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
