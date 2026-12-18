import assert from "node:assert/strict";

import type { BorrowerWorkspace } from "@src/types/legacy/borrower.types";
import createGrokService, {
  type GrokModel,
  type GrokRequest,
} from "@services/grok.service";
import createRepaymentAgent from "@services/repayment-agent.service";
import { inputs } from "@tests/fixtures/assessment";

const context = () => {
  const data = inputs();
  data.evidence.transfers.push({
    id: "T-1",
    accountId: "A-1",
    amountPaise: "2400000",
    receivedOn: "2026-08-28",
    reference: "synthetic",
    status: "unallocated",
    sourceRef: "synthetic:T-1",
  });
  const workspace: BorrowerWorkspace = {
    borrower: data.borrower,
    evidence: data.evidence,
    reviewCase: {
      id: "C-2084",
      borrowerId: data.borrower.id,
      title: "Synthetic",
      status: "open",
      createdAt: "2026-09-04T00:00:00Z",
    },
    summary: {
      overduePaise: "2400000",
      daysOverdue: 96,
      missingStatementMonths: 1,
    },
    assessments: [],
    investigations: [],
    axisCheck: "not_configured",
  };
  return {
    caseId: "C-2084",
    authorize: async () => true,
    loadWorkspace: async () => workspace,
    policies: {
      search: async () => [data.policy],
      exact: async () => data.policy,
    },
  };
};

const finding = () => ({
  summary: "Unallocated transfer requires allocation verification",
  conclusion: "needs_verification",
  citations: [
    {
      kind: "record",
      collection: "transfers",
      recordId: "T-1",
      sourceRef: "synthetic:T-1",
    },
  ],
  openQuestions: ["Does the verified ledger support allocation?"],
});

const scripted = (
  final = finding(),
  onRequest?: (request: GrokRequest, turn: number) => void,
): GrokModel => {
  let turn = 0;
  return {
    model: "test-grok",
    respond: async (request) => {
      onRequest?.(request, turn);
      const name = [
        "get_loan_schedule",
        "get_repayments",
        "find_unallocated_transfer",
        "submit_findings",
      ][turn++]!;
      return {
        status: "completed",
        output: [
          { type: "reasoning", encrypted_content: "test-encrypted-state" },
          {
            type: "function_call",
            name,
            call_id: String(turn),
            arguments: JSON.stringify(
              name === "submit_findings" ? { findings: [final] } : {},
            ),
          },
        ],
      };
    },
  };
};

describe("repayment investigation agent", () => {
  it("executes model-selected MCP calls and validates citations to returned records", async () => {
    const model = scripted(finding(), (request, turn) => {
      assert.match(request.instructions, /Never describe a transfer as posted/);
      if (turn)
        assert.ok(
          request.input.some(
            (item) => item.encrypted_content === "test-encrypted-state",
          ),
        );
    });
    const result = await createRepaymentAgent(model).run(context());
    assert.equal(result.toolCalls, 3);
    assert.equal(result.findings[0]?.conclusion, "needs_verification");
    assert.equal(result.findings[0]?.citations[0]?.kind, "record");
    assert.equal(result.model, "test-grok");
  });

  it("rejects invented citations even when the record looks plausible", async () => {
    const invalid = finding();
    invalid.citations[0]!.recordId = "T-FOREIGN";
    await assert.rejects(
      createRepaymentAgent(scripted(invalid)).run(context()),
      /not returned/,
    );
  });

  it("refuses to present a transfer as a verified observation", async () => {
    const invalid = { ...finding(), conclusion: "observation" };
    await assert.rejects(
      createRepaymentAgent(scripted(invalid)).run(context()),
      /needs verification/,
    );
  });

  it("requires actual tool use rather than accepting a canned final answer", async () => {
    const model: GrokModel = {
      model: "test",
      respond: async () => ({
        status: "completed",
        output: [
          {
            type: "function_call",
            name: "submit_findings",
            call_id: "1",
            arguments: JSON.stringify({ findings: [finding()] }),
          },
        ],
      }),
    };
    await assert.rejects(
      createRepaymentAgent(model).run(context()),
      /must investigate/,
    );
  });

  it("bounds repeated model turns and honors cancellation", async () => {
    const model: GrokModel = {
      model: "test",
      respond: async () => ({
        status: "completed",
        output: [
          {
            type: "function_call",
            name: "get_loan_schedule",
            call_id: "1",
            arguments: "{}",
          },
        ],
      }),
    };
    await assert.rejects(
      createRepaymentAgent(model).run(context()),
      /turn limit/,
    );
    await assert.rejects(
      createRepaymentAgent(model).run(
        context(),
        undefined,
        AbortSignal.abort(),
      ),
      /abort/i,
    );
  });

  it("returns explicitly inconclusive output when evidence remains insufficient", async () => {
    const result = await createRepaymentAgent(
      scripted({
        ...finding(),
        conclusion: "inconclusive",
        citations: [],
        openQuestions: ["Which verified record explains the allocation?"],
      }),
    ).run(context());
    assert.equal(result.findings[0]?.conclusion, "inconclusive");
  });
});

describe("Grok Responses adapter", () => {
  it("requires configured credentials and model", () => {
    assert.throws(
      () => createGrokService({ apiKey: "", model: "" }),
      /required/,
    );
  });

  it("uses the Responses endpoint without storing history and forwards cancellation", async () => {
    const signal = new AbortController().signal;
    const request: typeof fetch = async (url, init) => {
      assert.equal(url, "https://api.x.ai/v1/responses");
      assert.equal(init?.signal, signal);
      const body = JSON.parse(String(init?.body));
      assert.equal(body.store, false);
      assert.deepEqual(body.include, ["reasoning.encrypted_content"]);
      return new Response(JSON.stringify({ status: "completed", output: [] }));
    };
    await createGrokService(
      { apiKey: "test-only", model: "test-model" },
      request,
    ).respond({ instructions: "test", input: [], tools: [] }, signal);
  });

  it("does not expose provider error bodies and rejects incomplete responses", async () => {
    const config = { apiKey: "test-only", model: "test-model" };
    const args = { instructions: "test", input: [], tools: [] };
    await assert.rejects(
      createGrokService(
        config,
        async () => new Response("sensitive-provider-error", { status: 401 }),
      ).respond(args, AbortSignal.timeout(1000)),
      (error: Error) =>
        !error.message.includes("sensitive") &&
        error.message === "Grok request failed",
    );
    await assert.rejects(
      createGrokService(
        config,
        async () =>
          new Response(JSON.stringify({ status: "incomplete", output: [] })),
      ).respond(args, AbortSignal.timeout(1000)),
      /incomplete/,
    );
  });
});
