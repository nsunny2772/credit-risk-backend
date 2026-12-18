import { END, START, StateGraph, StateSchema } from "@langchain/langgraph";
import { z } from "zod";

import type {
  AgentName,
  AgentToolTrace,
  InvestigationRun,
} from "@src/validations/legacy/investigation.schema";
import {
  agentNames,
  newAttempt,
  type InvestigationRepository,
} from "@repositories/investigation.repository";
import { AppError } from "@utils/app-error";

export type ExecuteAgent = (
  name: AgentName,
  run: InvestigationRun,
  question?: string,
) => Promise<{
  model: string;
  findings: InvestigationRun["agents"][AgentName]["findings"];
  toolCalls: number;
  trace: AgentToolTrace[];
}>;

const createInvestigationWorkflow = (
  repository: InvestigationRepository,
  execute: ExecuteAgent,
) => {
  const attempt = async (
    caseId: string,
    runId: string,
    name: AgentName,
    question?: string,
  ) => {
    let claimed = false;
    const run = await repository.change(caseId, runId, (state) => {
      const row = state.run.agents[name];
      if (row.status !== "queued") return;
      row.status = "running";
      row.startedAt = new Date().toISOString();
      claimed = true;
      return { type: "agent_started", agent: name, attemptId: row.id };
    });
    if (!claimed) return;
    const attemptId = run.agents[name].id;
    try {
      const result = await execute(name, run, question);
      await repository.change(caseId, runId, (state) => {
        const row = state.run.agents[name];
        if (row.id !== attemptId || row.status !== "running") return;
        Object.assign(row, {
          status: "completed",
          completedAt: new Date().toISOString(),
          findings: result.findings,
          model: result.model,
          toolCalls: result.toolCalls,
          error: null,
        });
        return {
          type: "agent_completed",
          agent: name,
          attemptId,
          trace: result.trace,
        };
      });
    } catch (error) {
      await repository.change(caseId, runId, (state) => {
        const row = state.run.agents[name];
        if (row.id !== attemptId || row.status !== "running") return;
        const trace =
          error instanceof Error &&
          "toolTrace" in error &&
          Array.isArray(error.toolTrace)
            ? error.toolTrace
            : [];
        Object.assign(row, {
          status: "failed",
          completedAt: new Date().toISOString(),
          toolCalls: trace.length,
          error: {
            code:
              error instanceof AppError ? error.code : "INVESTIGATION_FAILED",
            message:
              "The agent could not finish. Its earlier findings remain available.",
            retryable: true,
          },
        });
        return { type: "agent_failed", agent: name, attemptId, trace };
      });
    }
  };
  const followUp = async (caseId: string, runId: string) => {
    const run = await repository.find(caseId, runId);
    if (
      run.followUp ||
      agentNames.some((name) => run.agents[name].status !== "completed")
    )
      return;
    for (const from of agentNames) {
      const finding = run.agents[from].findings.find(
        (row) =>
          row.followUp && row.followUp.to !== from && row.citations.length > 0,
      );
      if (!finding?.followUp) continue;
      const proposal = finding.followUp;
      let claimed = false;
      await repository.change(caseId, runId, (state) => {
        if (
          state.run.followUp ||
          state.run.agents[proposal.to].status !== "completed"
        )
          return;
        state.run.followUp = {
          from,
          to: proposal.to,
          question: proposal.question,
          triggeringFindingId: finding.id,
        };
        state.run.completedAt = null;
        const previous = state.run.agents[proposal.to];
        state.run.agents[proposal.to] = {
          ...newAttempt(proposal.to, previous.model),
          findings: previous.findings,
          startedAt: new Date().toISOString(),
        };
        claimed = true;
        return {
          type: "follow_up",
          previousAttempt: previous,
          proposal: state.run.followUp,
        };
      });
      if (claimed) await attempt(caseId, runId, proposal.to, proposal.question);
      return;
    }
  };
  const finish = (caseId: string, runId: string) =>
    repository.change(caseId, runId, (state) => {
      if (
        agentNames.every((name) =>
          ["completed", "failed"].includes(state.run.agents[name].status),
        )
      ) {
        state.run.completedAt = new Date().toISOString();
        return { type: "settled" };
      }
    });
  const run = async (caseId: string, runId: string, only?: AgentName) => {
    if (only) await attempt(caseId, runId, only);
    else {
      const State = new StateSchema({ runId: z.string() });
      const graph = new StateGraph(State)
        .addNode("repayment", async () => {
          await attempt(caseId, runId, "repayment");
          return {};
        })
        .addNode("cash_flow", async () => {
          await attempt(caseId, runId, "cash_flow");
          return {};
        })
        .addNode("follow_up", async () => {
          await followUp(caseId, runId);
          return {};
        })
        .addEdge(START, "repayment")
        .addEdge(START, "cash_flow")
        .addEdge(["repayment", "cash_flow"], "follow_up")
        .addEdge("follow_up", END)
        .compile();
      await graph.invoke({ runId }, { recursionLimit: 6 });
    }
    await finish(caseId, runId);
  };
  return { run };
};

export default createInvestigationWorkflow;
