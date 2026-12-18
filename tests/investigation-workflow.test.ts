import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import { v4 as uuid } from "uuid";

import type {
  AgentName,
  StoredInvestigation,
} from "@src/validations/legacy/investigation.schema";
import {
  newAttempt,
  type InvestigationRepository,
} from "@repositories/investigation.repository";
import createInvestigationWorkflow, {
  type ExecuteAgent,
} from "@services/investigation-workflow.service";
import createInvestigationService from "@services/investigation.service";
import { inputs } from "@tests/fixtures/assessment";

const fixture = () => {
  const data = inputs();
  let state: StoredInvestigation = {
    run: {
      id: uuid(),
      caseId: "C-2084",
      createdAt: new Date().toISOString(),
      completedAt: null,
      inputs: data,
      agents: {
        repayment: newAttempt("repayment", "test"),
        cash_flow: newAttempt("cash_flow", "test"),
      },
      followUp: null,
    },
    retries: {},
  };
  const events: unknown[] = [];
  const repository: InvestigationRepository = {
    authorize: async (caseId) => caseId === "C-2084",
    create: async () => ({ run: structuredClone(state.run), replayed: false }),
    change: async (_caseId, _runId, update) => {
      const next = structuredClone(state);
      const event = update(next);
      state = next;
      if (event !== undefined) events.push(event);
      return structuredClone(state.run);
    },
    find: async () => structuredClone(state.run),
    latest: async () => structuredClone(state.run),
  };
  const current = () => structuredClone(state.run);
  return { repository, events, current };
};

const completed: ExecuteAgent = async (name) => ({
  model: "test",
  toolCalls: 1,
  trace: [],
  findings: [
    {
      id: `${name}-1`,
      summary: "Synthetic test finding",
      conclusion: "observation",
      citations: [],
      openQuestions: [],
    },
  ],
});
const waitUntil = async (test: () => boolean) => {
  for (let i = 0; i < 100; i++) {
    if (test()) return;
    await delay(5);
  }
  assert.fail("Workflow did not reach the expected state");
};

describe("parallel investigation workflow", () => {
  it("reopens completion before a follow-up when an independent retry settled the run first", async () => {
    const { repository, current } = fixture();
    const find = repository.find;
    repository.find = async (caseId, runId) => {
      await repository.change(caseId, runId, (state) => {
        state.run.completedAt = new Date().toISOString();
        return { type: "concurrent_retry_settled" };
      });
      return find(caseId, runId);
    };
    const execute: ExecuteAgent = async (name, run, question) => {
      if (question) assert.equal(current().completedAt, null);
      const result = await completed(name, run);
      if (name === "repayment") {
        result.findings[0]!.citations = [
          {
            kind: "record",
            collection: "instalments",
            recordId: "I-1",
            sourceRef: "synthetic:schedule/I-1",
          },
        ];
        result.findings[0]!.followUp = {
          to: "cash_flow",
          question: "Check the cited account coverage",
        };
      }
      return result;
    };
    await createInvestigationWorkflow(repository, execute).run(
      "C-2084",
      current().id,
    );
    assert.ok(current().completedAt);
    assert.equal(current().followUp?.to, "cash_flow");
  });

  it("does not overwrite a replacement attempt with a stale completion", async () => {
    const { repository, current } = fixture();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const execute: ExecuteAgent = async (name, run) => {
      await gate;
      return completed(name, run);
    };
    const pending = createInvestigationWorkflow(repository, execute).run(
      "C-2084",
      current().id,
      "repayment",
    );
    await waitUntil(() => current().agents.repayment.status === "running");
    const replacement = newAttempt("repayment", "replacement-model");
    await repository.change("C-2084", current().id, (state) => {
      state.run.agents.repayment = replacement;
      return { type: "replacement" };
    });
    release();
    await pending;
    assert.deepEqual(current().agents.repayment, replacement);
    assert.equal(current().completedAt, null);
  });
  it("starts both LangGraph branches before either completes and publishes partial results", async () => {
    const fixtureData = fixture();
    const started = new Set<AgentName>();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const execute: ExecuteAgent = async (name, run) => {
      started.add(name);
      if (name === "cash_flow") await gate;
      return completed(name, run);
    };
    const pending = createInvestigationWorkflow(
      fixtureData.repository,
      execute,
    ).run("C-2084", fixtureData.current().id);
    await waitUntil(
      () =>
        started.size === 2 &&
        fixtureData.current().agents.repayment.status === "completed",
    );
    assert.equal(fixtureData.current().agents.cash_flow.status, "running");
    release();
    await pending;
    assert.ok(fixtureData.current().completedAt);
  });

  it("preserves the successful agent when the other fails", async () => {
    const { repository, current } = fixture();
    const execute: ExecuteAgent = async (name, run) => {
      if (name === "cash_flow") throw new Error("private provider detail");
      return completed(name, run);
    };
    await createInvestigationWorkflow(repository, execute).run(
      "C-2084",
      current().id,
    );
    assert.equal(current().agents.repayment.status, "completed");
    assert.equal(current().agents.cash_flow.status, "failed");
    assert.doesNotMatch(JSON.stringify(current()), /private provider/);
  });

  it("executes at most one cited cross-agent follow-up and preserves its prior attempt in audit", async () => {
    const { repository, current, events } = fixture();
    const calls: AgentName[] = [];
    const execute: ExecuteAgent = async (name, run, question) => {
      calls.push(name);
      const result = await completed(name, run);
      result.findings[0]!.citations = [
        {
          kind: "record",
          collection: "instalments",
          recordId: "I-1",
          sourceRef: "synthetic:schedule/I-1",
        },
      ];
      result.findings[0]!.followUp = {
        to: name === "repayment" ? "cash_flow" : "repayment",
        question: question ?? "Check coverage for the transfer period",
      };
      return result;
    };
    await createInvestigationWorkflow(repository, execute).run(
      "C-2084",
      current().id,
    );
    assert.equal(calls.length, 3);
    assert.equal(current().followUp?.from, "repayment");
    assert.equal(current().followUp?.to, "cash_flow");
    assert.ok(JSON.stringify(events).includes("previousAttempt"));
  });

  it("retries only the failed attempt while the other agent is still running", async () => {
    const { repository, current } = fixture();
    let count = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const execute: ExecuteAgent = async (name, run) => {
      if (name === "cash_flow") await gate;
      if (name === "repayment" && count++ === 0) throw new Error("failure");
      return completed(name, run);
    };
    const service = createInvestigationService(repository, execute, {
      investigationsEnabled: true,
      grokApiKey: "test-only",
      grokModel: "test",
    });
    await service.create("C-2084", uuid(), {});
    await waitUntil(
      () =>
        current().agents.repayment.status === "failed" &&
        current().agents.cash_flow.status === "running",
    );
    const failedAttemptId = current().agents.repayment.id;
    const otherAttemptId = current().agents.cash_flow.id;
    const key = uuid();
    await service.retry("C-2084", current().id, key, {
      agent: "repayment",
      failedAttemptId,
    });
    await service.retry("C-2084", current().id, key, {
      agent: "repayment",
      failedAttemptId,
    });
    await waitUntil(() => current().agents.repayment.status === "completed");
    assert.equal(count, 2);
    assert.equal(current().agents.cash_flow.id, otherAttemptId);
    release();
    await waitUntil(() => Boolean(current().completedAt));
    await assert.rejects(
      service.retry("C-2084", current().id, uuid(), {
        agent: "repayment",
        failedAttemptId,
      }),
      /current failed/,
    );
  });

  it("rejects client-owned inputs, unavailable case access and missing model configuration", async () => {
    const { repository } = fixture();
    const service = createInvestigationService(repository, completed, {
      investigationsEnabled: true,
      grokApiKey: "",
      grokModel: "",
    });
    await assert.rejects(
      service.create("C-2084", uuid(), { evidence: {} }),
      /server-owned/,
    );
    await assert.rejects(service.create("C-9999", uuid(), {}), /access/);
    await assert.rejects(service.create("C-2084", uuid(), {}), /Grok API key/);
  });
});
