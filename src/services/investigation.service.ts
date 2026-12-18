import { validate as isUuid } from "uuid";
import { z } from "zod";

import type { Config } from "@config";
import type { AgentName } from "@src/validations/legacy/investigation.schema";
import {
  agentNames,
  newAttempt,
  type InvestigationRepository,
} from "@repositories/investigation.repository";
import createInvestigationWorkflow, {
  type ExecuteAgent,
} from "@services/investigation-workflow.service";
import { AppError } from "@utils/app-error";

const retrySchema = z
  .object({
    agent: z.enum(["repayment", "cash_flow"]),
    failedAttemptId: z.string().uuid(),
  })
  .strict();

const createInvestigationService = (
  repository: InvestigationRepository,
  execute: ExecuteAgent,
  config: Pick<Config, "investigationsEnabled" | "grokApiKey" | "grokModel">,
) => {
  const active = new Set<string>();
  const workflow = createInvestigationWorkflow(repository, execute);
  const access = async (caseId: string) => {
    if (!/^C-\d{4}$/.test(caseId))
      throw new AppError(400, "INVALID_ID", "Invalid case ID");
    if (!config.investigationsEnabled || !(await repository.authorize(caseId)))
      throw new AppError(
        403,
        "CASE_ACCESS_DENIED",
        "Synthetic demo investigation access is disabled or unavailable",
      );
  };
  const configured = () => {
    if (!config.grokApiKey || !config.grokModel)
      throw new AppError(
        503,
        "MODEL_NOT_CONFIGURED",
        "Configure backend Grok API key and model before running investigations",
      );
    if (active.size >= 4)
      throw new AppError(
        429,
        "INVESTIGATION_CAPACITY",
        "Investigation capacity reached",
      );
  };
  const requestKey = (value?: string) => {
    if (!value || !isUuid(value))
      throw new AppError(
        400,
        "INVALID_REQUEST_KEY",
        "A UUID Idempotency-Key is required",
      );
    return value;
  };
  const schedule = (caseId: string, runId: string, only?: AgentName) => {
    const job = `${runId}:${only ?? "all"}`;
    if (active.has(job)) return;
    active.add(job);
    void workflow
      .run(caseId, runId, only)
      .catch(async () => {
        try {
          await repository.change(caseId, runId, (state) => {
            for (const name of agentNames)
              if (["queued", "running"].includes(state.run.agents[name].status))
                Object.assign(state.run.agents[name], {
                  status: "failed",
                  completedAt: new Date().toISOString(),
                  error: {
                    code: "INTERRUPTED",
                    message: "Investigation interrupted. Retry this agent.",
                    retryable: true,
                  },
                });
            state.run.completedAt = new Date().toISOString();
            return { type: "workflow_interrupted" };
          });
        } catch {
          return undefined;
        }
      })
      .finally(() => active.delete(job));
  };
  const capabilities = () => ({
    enabled: config.investigationsEnabled,
    configured: Boolean(config.grokApiKey && config.grokModel),
    syntheticOnly: true,
  });
  const create = async (
    caseId: string,
    key: string | undefined,
    body: unknown,
  ) => {
    if (
      !z
        .object({})
        .strict()
        .safeParse(body ?? {}).success
    )
      throw new AppError(
        400,
        "INVALID_REQUEST",
        "Investigation inputs are server-owned; send an empty object",
      );
    const id = requestKey(key);
    await access(caseId);
    configured();
    const result = await repository.create(caseId, id, config.grokModel);
    if (!result.replayed) schedule(caseId, result.run.id);
    return result.run;
  };
  const find = async (caseId: string, runId: string) => {
    if (!isUuid(runId))
      throw new AppError(400, "INVALID_ID", "Invalid investigation ID");
    await access(caseId);
    return repository.find(caseId, runId);
  };
  const latest = async (caseId: string) => {
    await access(caseId);
    return repository.latest(caseId);
  };
  const retry = async (
    caseId: string,
    runId: string,
    key: string | undefined,
    body: unknown,
  ) => {
    const parsed = retrySchema.safeParse(body);
    if (!parsed.success)
      throw new AppError(
        400,
        "INVALID_REQUEST",
        "Retry requires an agent and failed attempt ID",
      );
    const id = requestKey(key);
    await find(caseId, runId);
    configured();
    let claimed = false;
    const run = await repository.change(caseId, runId, (state) => {
      const existing = state.retries[id];
      if (existing) {
        if (
          existing.agent !== parsed.data.agent ||
          existing.failedAttemptId !== parsed.data.failedAttemptId
        )
          throw new AppError(
            409,
            "REQUEST_KEY_REUSED",
            "Request key belongs to a different retry",
          );
        return;
      }
      if (Object.keys(state.retries).length >= 20)
        throw new AppError(
          409,
          "RETRY_LIMIT",
          "Start a new investigation after the retry limit",
        );
      const previous = state.run.agents[parsed.data.agent];
      if (active.has(`${runId}:${parsed.data.agent}`))
        throw new AppError(409, "RUN_ACTIVE", "This agent is already retrying");
      if (
        previous.status !== "failed" ||
        previous.id !== parsed.data.failedAttemptId
      )
        throw new AppError(
          409,
          "STALE_ATTEMPT",
          "Only the current failed attempt can be retried",
        );
      state.retries[id] = parsed.data;
      state.run.agents[parsed.data.agent] = {
        ...newAttempt(parsed.data.agent, config.grokModel),
        findings: previous.findings,
        startedAt: new Date().toISOString(),
      };
      state.run.completedAt = null;
      claimed = true;
      return { type: "retry", previousAttempt: previous };
    });
    if (claimed) schedule(caseId, runId, parsed.data.agent);
    return run;
  };
  return { capabilities, create, find, latest, retry };
};

export type InvestigationService = ReturnType<
  typeof createInvestigationService
>;
export default createInvestigationService;
