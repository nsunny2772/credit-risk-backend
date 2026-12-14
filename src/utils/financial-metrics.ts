import {
  FinancialInputType as Input,
  FINANCIAL_FORMULA_VERSION,
} from "@constants/financial-metrics.constants";
import type {
  FinancialCalculation,
  FinancialMetric,
  FinancialRatioInput,
} from "@src/types/financial-metrics.types";

const calculateFinancialMetrics = ({
  inputs,
  period,
}: FinancialCalculation) => {
  const values = new Map(
    inputs.map((input) => [input.type, BigInt(input.amountPaise)]),
  );
  const ratio = ({
    id,
    numeratorType,
    denominatorType,
  }: FinancialRatioInput): FinancialMetric => {
    const numerator = values.get(numeratorType);
    const denominator = values.get(denominatorType);
    const base = {
      id,
      unit: "ratio" as const,
      inputTypes: [numeratorType, denominatorType],
      numerator: numerator?.toString() ?? null,
      denominator: denominator?.toString() ?? null,
    };
    if (numerator === undefined || denominator === undefined)
      return { ...base, status: "missing_input", value: null };
    if (denominator <= 0n)
      return { ...base, status: "undefined_denominator", value: null };
    const negative = numerator < 0n;
    const magnitude = negative ? -numerator : numerator;
    const rounded = (magnitude * 1000000n + denominator / 2n) / denominator;
    const value = `${negative && rounded ? "-" : ""}${rounded / 1000000n}.${(rounded % 1000000n).toString().padStart(6, "0")}`;
    return { ...base, status: "calculated", value };
  };
  const inflow = values.get(Input.CASH_INFLOW);
  const outflow = values.get(Input.CASH_OUTFLOW);
  const net: FinancialMetric = {
    id: "net_cash_flow",
    unit: "paise",
    inputTypes: [Input.CASH_INFLOW, Input.CASH_OUTFLOW],
    numerator: inflow?.toString() ?? null,
    denominator: null,
    status:
      inflow === undefined || outflow === undefined
        ? "missing_input"
        : "calculated",
    value:
      inflow === undefined || outflow === undefined
        ? null
        : (inflow - outflow).toString(),
  };
  return {
    formulaVersion: FINANCIAL_FORMULA_VERSION,
    period,
    currency: "INR" as const,
    rounding:
      "ratios: six decimal places, half away from zero; money: integer paise",
    metrics: [
      ratio({
        id: "dti",
        numeratorType: Input.DEBT_SERVICE,
        denominatorType: Input.GROSS_INCOME,
      }),
      ratio({
        id: "dscr",
        numeratorType: Input.OPERATING_INCOME,
        denominatorType: Input.DEBT_SERVICE,
      }),
      net,
    ],
  };
};
export default calculateFinancialMetrics;
