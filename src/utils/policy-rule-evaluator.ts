import { RuleOperator } from "@constants/policy-rules.constants";
import type { EvaluateRulesInput } from "@src/types/policy-rules.types";

const scaled = (value: string) => {
  const negative = value.startsWith("-");
  const [whole = "0", fraction = ""] = value.replace(/^-/, "").split(".");
  return (
    (BigInt(whole) * 1000000n + BigInt(fraction.padEnd(6, "0"))) *
    (negative ? -1n : 1n)
  );
};
const evaluatePolicyRules = ({ definition, metrics }: EvaluateRulesInput) => {
  const results = definition.rules.map((rule) => {
    const metric = metrics.find((metric) => metric.id === rule.metric);
    const base = {
      ruleId: rule.id,
      metric: rule.metric,
      operator: rule.operator,
      threshold: rule.threshold,
      unit: rule.unit,
      mandatory: rule.mandatory,
      possiblePoints: rule.points,
      source: rule.source,
      observedValue: metric?.value ?? null,
      observedNumerator: metric?.numerator ?? null,
      observedDenominator: metric?.denominator ?? null,
      comparisonBasis: "exact stored inputs; displayed ratios are rounded",
    };
    if (
      !metric ||
      metric.status !== "calculated" ||
      metric.value === null ||
      metric.unit !== rule.unit
    )
      return { ...base, outcome: "unknown" as const, points: 0 };
    const left =
      rule.unit === "paise"
        ? BigInt(metric.value) * 1000000n
        : metric.numerator === null
          ? null
          : BigInt(metric.numerator) * 1000000n;
    const right =
      rule.unit === "paise"
        ? scaled(rule.threshold)
        : metric.denominator === null
          ? null
          : scaled(rule.threshold) * BigInt(metric.denominator);
    if (left === null || right === null)
      return { ...base, outcome: "unknown" as const, points: 0 };
    const passed =
      rule.operator === RuleOperator.LT
        ? left < right
        : rule.operator === RuleOperator.LTE
          ? left <= right
          : rule.operator === RuleOperator.GT
            ? left > right
            : rule.operator === RuleOperator.GTE
              ? left >= right
              : left === right;
    return {
      ...base,
      outcome: passed ? ("pass" as const) : ("fail" as const),
      points: passed ? rule.points : 0,
    };
  });
  const unknown = results.some((result) => result.outcome === "unknown");
  return {
    methodology: definition.methodology,
    version: definition.version,
    status: unknown ? "insufficient_evidence" : "evaluated",
    score: unknown
      ? null
      : results.reduce((sum, result) => sum + result.points, 0),
    maximumScore: definition.rules.reduce((sum, rule) => sum + rule.points, 0),
    signal: unknown
      ? "insufficient_evidence"
      : results.some((result) => result.mandatory && result.outcome === "fail")
        ? "criteria_not_met"
        : "criteria_met",
    results,
    finalLendingDecision: null,
  };
};
export default evaluatePolicyRules;
