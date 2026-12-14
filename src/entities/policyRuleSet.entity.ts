import {
  Entity,
  Index,
  Column,
  PrimaryColumn,
  ForeignKey,
  Unique,
  Check,
} from "typeorm";

import { PolicyVersionEntity } from "@src/entities/policyVersion.entity";
import { RuleSetStatus } from "@constants/policy-rules.constants";
import type {
  RuleSetDefinition,
  RuleSource,
} from "@src/types/policy-rules.types";

@Index("one_active_policy_rule_set", { synchronize: false })
@Entity({ name: "policy_rule_sets", schema: "underwriting" })
@ForeignKey(
  () => PolicyVersionEntity,
  ["organizationId", "policyVersionId"],
  ["organizationId", "id"],
)
@Unique("rule_set_version", ["organizationId", "policyVersionId", "version"])
@Check(
  "rule_set_status",
  "status IN ('candidate','reviewed','active','retired')",
)
export class PolicyRuleSetEntity {
  @PrimaryColumn({ type: "uuid", name: "organization_id" })
  organizationId: string;
  @PrimaryColumn({ type: "uuid" }) id: string;
  @Column({ type: "uuid", name: "policy_version_id" }) policyVersionId: string;
  @Column({ type: "text" }) version: string;
  @Column({ type: "jsonb" }) definition: RuleSetDefinition;
  @Column({ type: "jsonb" }) sources: RuleSource[];
  @Column({ type: "text", default: RuleSetStatus.CANDIDATE })
  status: RuleSetStatus;
  @Column({ type: "text", name: "created_by" }) createdBy: string;
  @Column({ type: "text", name: "request_hash" }) requestHash: string;
  @Column({ type: "text", name: "reviewed_by", nullable: true }) reviewedBy:
    string | null;
  @Column({ type: "timestamptz", name: "reviewed_at", nullable: true })
  reviewedAt: Date | null;
  @Column({ type: "text", name: "activated_by", nullable: true }) activatedBy:
    string | null;
  @Column({ type: "timestamptz", name: "activated_at", nullable: true })
  activatedAt: Date | null;
  @Column({ type: "timestamptz", name: "created_at", default: () => "now()" })
  createdAt: Date;
}
