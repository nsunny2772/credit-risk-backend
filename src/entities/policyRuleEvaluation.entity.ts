import { Entity, Column, PrimaryColumn, ForeignKey } from "typeorm";

import { UnderwritingAssessmentEntity } from "@src/entities/underwritingAssessment.entity";
import { PolicyRuleSetEntity } from "@src/entities/policyRuleSet.entity";
import type evaluatePolicyRules from "@utils/policy-rule-evaluator";

@Entity({ name: "policy_rule_evaluations", schema: "underwriting" })
@ForeignKey(() => UnderwritingAssessmentEntity, ["assessmentId"], ["id"], {
  name: "policy_rule_evaluations_assessment_id_fkey",
})
@ForeignKey(() => PolicyRuleSetEntity, ["ruleSetId"], ["id"], {
  name: "policy_rule_evaluations_rule_set_id_fkey",
})
export class PolicyRuleEvaluationEntity {
  @PrimaryColumn({
    type: "uuid",
    primaryKeyConstraintName: "policy_rule_evaluations_pkey",
  })
  id: string;
  @Column({ type: "uuid", name: "assessment_id" }) assessmentId: string;
  @Column({ type: "uuid", name: "rule_set_id", nullable: true }) ruleSetId:
    string | null;
  @Column({ type: "uuid", name: "metric_run_id", nullable: true }) metricRunId:
    string | null;
  @Column({ type: "jsonb", nullable: true }) result: ReturnType<
    typeof evaluatePolicyRules
  > | null;
  @Column({ type: "text", name: "created_by" }) createdBy: string;
  @Column({ type: "timestamptz", name: "created_at", default: () => "now()" })
  createdAt: Date;
}
