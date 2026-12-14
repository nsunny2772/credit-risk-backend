import { z } from "zod";

import { RuleOperator } from "@constants/policy-rules.constants";

export const policyRuleSchema = z
  .object({
    id: z.uuid(),
    metric: z.enum(["dti", "dscr", "net_cash_flow"]),
    operator: z.enum(RuleOperator),
    threshold: z.string().regex(/^-?(0|[1-9]\d{0,16})(?:\.\d{1,6})?$/),
    unit: z.enum(["ratio", "paise"]),
    points: z.number().int().min(0).max(1000),
    mandatory: z.boolean(),
    source: z
      .object({ chunkId: z.uuid(), quote: z.string().trim().min(1).max(4000) })
      .strict(),
  })
  .strict()
  .refine((rule) =>
    rule.metric === "net_cash_flow"
      ? rule.unit === "paise" && !rule.threshold.includes(".")
      : rule.unit === "ratio",
  );
export const ruleSetSchema = z
  .object({
    version: z.string().trim().min(1).max(100),
    methodology: z.literal("sum_passed_points"),
    rules: z
      .array(policyRuleSchema)
      .min(1)
      .max(50)
      .refine(
        (rules) =>
          new Set(rules.map((rule) => rule.id)).size === rules.length &&
          rules.reduce((sum, rule) => sum + rule.points, 0) > 0 &&
          rules.reduce((sum, rule) => sum + rule.points, 0) <= 10000,
      ),
  })
  .strict();
