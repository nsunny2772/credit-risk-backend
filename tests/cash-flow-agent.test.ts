import assert from "node:assert/strict";

import type { BorrowerWorkspace } from "@src/types/legacy/borrower.types";
import createCashFlowAgent from "@services/cash-flow-agent.service";
import type { GrokModel } from "@services/grok.service";
import { inputs } from "@tests/fixtures/assessment";

const context = () => {
  const data = inputs();
  data.evidence.accounts.push({
    id: "A-2084",
    label: "Synthetic",
    maskedNumber: "1842",
    currency: "INR",
  });
  data.evidence.statements.push(
    {
      id: "S-JUL",
      accountId: "A-2084",
      period: "2026-07-01",
      status: "verified",
      sourceRef: "synthetic:jul",
      verifiedAt: "2026-08-01T00:00:00Z",
    },
    {
      id: "S-AUG",
      accountId: "A-2084",
      period: "2026-08-01",
      status: "missing",
      sourceRef: null,
      verifiedAt: null,
    },
  );
  data.evidence.transactions.push(
    {
      id: "TX-JUL",
      statementId: "S-JUL",
      amountPaise: "12000000",
      bookedOn: "2026-07-30",
      description: "Synthetic credit",
      sourceRef: "synthetic:jul/1",
    },
    {
      id: "TX-UNVERIFIED",
      statementId: "S-AUG",
      amountPaise: "900000",
      bookedOn: "2026-08-30",
      description: "Must be excluded",
      sourceRef: "synthetic:unverified",
    },
  );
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
  summary:
    "August 2026 statement missing for account A-2084; cash flow for that period is unknown",
  conclusion: "needs_verification",
  citations: [
    {
      kind: "record",
      collection: "statements",
      recordId: "S-AUG",
      sourceRef: null,
    },
  ],
  openQuestions: ["Can the analyst obtain and verify the August statement?"],
});

const scripted = (
  names = ["get_statement_coverage", "get_statement_activity"],
  result: unknown = finding(),
): GrokModel => {
  let turn = 0;
  return {
    model: "test-grok",
    respond: async (request) => {
      assert.match(request.instructions, /Axis checks remain Not configured/);
      const name = names[turn++] ?? "submit_findings";
      return {
        status: "completed",
        output: [
          {
            type: "function_call",
            name,
            call_id: String(turn),
            arguments: JSON.stringify(
              name === "submit_findings" ? { findings: [result] } : {},
            ),
          },
        ],
      };
    },
  };
};

describe("cash-flow investigation agent", () => {
  it("investigates coverage and activity with cited missing account/period evidence", async () => {
    const result = await createCashFlowAgent(scripted()).run(context());
    assert.equal(result.toolCalls, 2);
    assert.equal(result.findings[0]?.id, "cash_flow-1");
    assert.match(result.findings[0]!.summary, /August 2026.*A-2084/);
    const activity = JSON.stringify(result.trace[1]?.result);
    assert.match(activity, /TX-JUL/);
    assert.doesNotMatch(activity, /TX-UNVERIFIED/);
  });

  it("rejects missing-period claims supported by foreign statement IDs", async () => {
    const invalid = finding();
    invalid.citations[0]!.recordId = "S-FOREIGN";
    await assert.rejects(
      createCashFlowAgent(scripted(undefined, invalid)).run(context()),
      /not returned/,
    );
  });

  it("requires coverage lookup before supported cash-flow findings", async () => {
    const result = {
      ...finding(),
      citations: [
        {
          kind: "record",
          collection: "transactions",
          recordId: "TX-JUL",
          sourceRef: "synthetic:jul/1",
        },
      ],
    };
    await assert.rejects(
      createCashFlowAgent(scripted(["get_statement_activity"], result)).run(
        context(),
      ),
      /mandatory evidence/,
    );
  });

  it("does not accept an unverified transaction as a citation", async () => {
    const result = {
      ...finding(),
      citations: [
        {
          kind: "record",
          collection: "transactions",
          recordId: "TX-UNVERIFIED",
          sourceRef: "synthetic:unverified",
        },
      ],
    };
    await assert.rejects(
      createCashFlowAgent(scripted(undefined, result)).run(context()),
      /not returned/,
    );
  });

  it("restricts tool access to the cash-flow tool set", async () => {
    await assert.rejects(
      createCashFlowAgent(scripted(["get_repayments"])).run(context()),
      /unavailable/,
    );
  });

  it("can return an explicitly inconclusive finding without inventing missing cash flow", async () => {
    const result = await createCashFlowAgent(
      scripted(["get_statement_coverage"], {
        summary: "Coverage is incomplete; August activity is unknown",
        conclusion: "inconclusive",
        citations: [],
        openQuestions: ["Please verify the missing account statement"],
      }),
    ).run(context());
    assert.equal(result.findings[0]?.conclusion, "inconclusive");
  });
});
