import { Entity, Column, PrimaryColumn, ForeignKey, Unique } from "typeorm";

import { UnderwritingAssessmentEntity } from "@src/entities/underwritingAssessment.entity";
import type { ReviewAction, ReviewState } from "@constants/review.constants";

@Entity({ name: "review_events", schema: "underwriting" })
@ForeignKey(() => UnderwritingAssessmentEntity, ["assessmentId"], ["id"], {
  name: "review_events_assessment_id_fkey",
})
@Unique("review_revision", ["assessmentId", "revision"])
export class ReviewEventEntity {
  @PrimaryColumn({
    type: "uuid",
    primaryKeyConstraintName: "review_events_pkey",
  })
  id: string;
  @Column({ type: "uuid", name: "assessment_id" }) assessmentId: string;
  @Column({ type: "integer" }) revision: number;
  @Column({ type: "text" }) action: ReviewAction;
  @Column({ type: "text", name: "state_after" }) stateAfter: ReviewState;
  @Column({ type: "text" }) reason: string;
  @Column({ type: "text", name: "actor_subject" }) actorSubject: string;
  @Column({ type: "text", name: "request_hash" }) requestHash: string;
  @Column({ type: "jsonb" }) warnings: string[];
  @Column({ type: "boolean", name: "acknowledged_limitations" })
  acknowledgedLimitations: boolean;
  @Column({ type: "uuid", name: "metric_run_id", nullable: true }) metricRunId:
    string | null;
  @Column({ type: "uuid", name: "rule_evaluation_id", nullable: true })
  ruleEvaluationId: string | null;
  @Column({ type: "integer", name: "application_revision" })
  applicationRevision: number;
  @Column({ type: "timestamptz", name: "created_at", default: () => "now()" })
  createdAt: Date;
}
