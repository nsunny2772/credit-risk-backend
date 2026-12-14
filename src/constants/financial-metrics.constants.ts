export enum FinancialInputType {
  GROSS_INCOME = "gross_income",
  DEBT_SERVICE = "debt_service",
  OPERATING_INCOME = "operating_income",
  CASH_INFLOW = "cash_inflow",
  CASH_OUTFLOW = "cash_outflow",
}
export const FINANCIAL_FORMULA_VERSION = "monthly-metrics-v1";
export const FINANCIAL_ERRORS = {
  INVALID: {
    code: "INVALID_FINANCIAL_INPUT",
    message: "Provide verified monthly inputs with exact source references",
  },
  SOURCE: {
    code: "FINANCIAL_SOURCE_UNAVAILABLE",
    message: "Financial source evidence is not available for this application",
  },
  AMOUNT: {
    code: "FINANCIAL_AMOUNT_MISMATCH",
    message: "The amount must match its quoted source value",
  },
} as const;
