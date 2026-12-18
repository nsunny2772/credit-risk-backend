import type { Policy } from "@src/types/legacy/borrower.types";
import type { WorkbenchRepository } from "@repositories/workbench.repository";
import {
  DEMO_POLICY_ID,
  isConfiguredOverduePolicy,
} from "@services/policy-engine";
import { AppError } from "@utils/app-error";

const createWorkbenchService = (
  repository: WorkbenchRepository,
  policies: () => Promise<Policy[]>,
) => {
  const validateCase = (caseId: string) => {
    if (!/^C-\d{4}$/.test(caseId))
      throw new AppError(400, "INVALID_ID", "Invalid case reference");
  };
  const portfolio = () => repository.portfolio();
  const queue = () => repository.queue();
  const activity = (caseId?: string) => {
    if (caseId) validateCase(caseId);
    return repository.activity(caseId);
  };
  const investigationEvent = (caseId: string, sequence: string) => {
    validateCase(caseId);
    if (!/^[1-9]\d{0,17}$/.test(sequence))
      throw new AppError(400, "INVALID_ID", "Invalid event reference");
    return repository.investigationEvent(caseId, sequence);
  };
  const policyConfiguration = async () => {
    const source = (await policies()).find((row) => row.id === DEMO_POLICY_ID);
    const configured = source
      ? isConfiguredOverduePolicy(source, "2026-09-04")
      : false;
    return [
      {
        id: "rbi-term-loan-overdue",
        name: "RBI term-loan overdue criterion",
        status: configured ? "configured" : "not_configured",
        policyVersionId: configured ? source!.id : null,
        assessmentDate: "2026-09-04",
        description:
          "Strictly more than 90 days, within the verified ordinary commercial-bank term-loan demo scope. This is not a complete NPA classification.",
      },
      {
        id: "axis-cash-flow",
        name: "Axis-specific cash-flow thresholds",
        status: "not_configured",
        policyVersionId: null,
        assessmentDate: null,
        description:
          "Public reference documents do not establish an approved executable threshold. Cash-flow changes remain observations.",
      },
    ];
  };

  return {
    portfolio,
    queue,
    activity,
    investigationEvent,
    policyConfiguration,
  };
};

export type WorkbenchService = ReturnType<typeof createWorkbenchService>;

export default createWorkbenchService;
