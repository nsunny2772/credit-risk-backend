export enum AssessmentAgentRole {
  CASH_FLOW = "cash_flow",
  CREDIT_HISTORY = "credit_history",
  DEBT_CAPACITY = "debt_capacity",
  POLICY_COMPLIANCE = "policy_compliance",
}
export enum AssessmentToolName {
  APPLICATION = "get_application_summary",
  METRICS = "get_financial_metrics",
  EVIDENCE = "get_borrower_evidence",
  POLICY_SEARCH = "search_policy",
  POLICY_SOURCE = "get_policy_source",
}
export const ASSESSMENT_TOOL_LIMIT = 16;
export const ASSESSMENT_TOOL_PERMISSIONS: Record<
  AssessmentAgentRole,
  readonly AssessmentToolName[]
> = {
  [AssessmentAgentRole.CASH_FLOW]: [
    AssessmentToolName.APPLICATION,
    AssessmentToolName.METRICS,
    AssessmentToolName.EVIDENCE,
    AssessmentToolName.POLICY_SEARCH,
    AssessmentToolName.POLICY_SOURCE,
  ],
  [AssessmentAgentRole.CREDIT_HISTORY]: [
    AssessmentToolName.APPLICATION,
    AssessmentToolName.EVIDENCE,
    AssessmentToolName.POLICY_SEARCH,
    AssessmentToolName.POLICY_SOURCE,
  ],
  [AssessmentAgentRole.DEBT_CAPACITY]: [
    AssessmentToolName.APPLICATION,
    AssessmentToolName.METRICS,
    AssessmentToolName.EVIDENCE,
    AssessmentToolName.POLICY_SEARCH,
    AssessmentToolName.POLICY_SOURCE,
  ],
  [AssessmentAgentRole.POLICY_COMPLIANCE]: [
    AssessmentToolName.APPLICATION,
    AssessmentToolName.METRICS,
    AssessmentToolName.EVIDENCE,
    AssessmentToolName.POLICY_SEARCH,
    AssessmentToolName.POLICY_SOURCE,
  ],
};
