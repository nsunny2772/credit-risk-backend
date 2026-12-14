import type { GrokModel } from "@services/grok.service";
import createInvestigationAgent from "@services/investigation-agent.service";

const createRepaymentAgent = (model: GrokModel) =>
  createInvestigationAgent(model, {
    name: "repayment",
    task: "Investigate repayment evidence and any unallocated transfer requiring verification.",
    instructions:
      "You are the repayment agent. Inspect loan schedules and verified posted repayments before making supported findings. Investigate unallocated transfers as candidate matches requiring verification.",
    tools: [
      "get_loan_schedule",
      "get_repayments",
      "find_unallocated_transfer",
      "search_policy",
      "get_policy_clause",
    ],
    requiredTools: ["get_loan_schedule", "get_repayments"],
  });

export default createRepaymentAgent;
