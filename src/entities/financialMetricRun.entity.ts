import { Entity, Column, PrimaryColumn, ForeignKey } from "typeorm";

import { ApplicationEntity } from "@src/entities/application.entity";
import type { FinancialCalculation } from "@src/types/financial-metrics.types";
import type calculateFinancialMetrics from "@utils/financial-metrics";

@Entity({ name: "financial_metric_runs", schema: "underwriting" })
@ForeignKey(() => ApplicationEntity, ["applicationId"], ["id"], {
  name: "financial_metric_runs_application_id_fkey",
})
export class FinancialMetricRunEntity {
  @PrimaryColumn({
    type: "uuid",
    primaryKeyConstraintName: "financial_metric_runs_pkey",
  })
  id: string;
  @Column({ type: "uuid", name: "application_id" }) applicationId: string;
  @Column({ type: "integer", name: "application_revision" })
  applicationRevision: number;
  @Column({ type: "jsonb" }) inputs: FinancialCalculation;
  @Column({ type: "jsonb" }) result: ReturnType<
    typeof calculateFinancialMetrics
  >;
  @Column({ type: "text", name: "verified_by" }) verifiedBy: string;
  @Column({ type: "timestamptz", name: "created_at", default: () => "now()" })
  createdAt: Date;
}
