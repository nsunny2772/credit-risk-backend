import type { GrokModel } from "@services/grok.service";
import createInvestigationAgent from "@services/investigation-agent.service";

const createCashFlowAgent = (model: GrokModel) =>
  createInvestigationAgent(model, {
    name: "cash_flow",
    task: "Investigate statement coverage and verified cash-flow activity. Identify any missing account statement period and evidence needed next.",
    instructions:
      "You are the cash-flow agent. Inspect statement coverage before supported findings. Identify the exact account and period through the cited statement record. Use verified statement activity for cash-flow observations; a missing period is unknown, never zero. Do not invent bank thresholds or upgrade Axis checks from Not configured. You may inspect an unallocated transfer when a cross-agent question makes its account coverage relevant. Do not claim ledger allocation or a changed overdue result. Distinguish missing evidence from verified activity and ask concrete open questions when coverage is insufficient.",
    tools: [
      "get_statement_coverage",
      "get_statement_activity",
      "find_unallocated_transfer",
      "search_policy",
      "get_policy_clause",
    ],
    requiredTools: ["get_statement_coverage"],
  });

export default createCashFlowAgent;
