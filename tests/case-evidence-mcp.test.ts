import assert from "node:assert/strict";

import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";

import { createCaseEvidenceServer } from "@src/mcp/case-evidence";
import type { BorrowerWorkspace } from "@src/types/legacy/borrower.types";
import { inputs } from "@tests/fixtures/assessment";

const fixture = (): BorrowerWorkspace => {
  const data = inputs();
  data.evidence.accounts.push({
    id: "A-1",
    label: "Synthetic",
    maskedNumber: "1842",
    currency: "INR",
  });
  data.evidence.transfers.push({
    id: "T-1",
    accountId: "A-1",
    amountPaise: "2400000",
    receivedOn: "2026-08-28",
    reference: "synthetic",
    status: "unallocated",
    sourceRef: "synthetic:transfer/T-1",
  });
  data.evidence.statements.push({
    id: "S-1",
    accountId: "A-1",
    period: "2026-08-01",
    status: "missing",
    sourceRef: null,
    verifiedAt: null,
  });
  return {
    borrower: data.borrower,
    reviewCase: {
      id: "C-2084",
      borrowerId: data.borrower.id,
      title: "Synthetic",
      status: "open",
      createdAt: "2026-09-04T00:00:00Z",
    },
    evidence: data.evidence,
    summary: {
      overduePaise: "2400000",
      daysOverdue: 96,
      missingStatementMonths: 1,
    },
    assessments: [],
    investigations: [],
    axisCheck: "not_configured",
  };
};

describe("case-scoped MCP evidence", () => {
  const setup = async () => {
    const workspace = fixture();
    let allowed = true;
    const server = await createCaseEvidenceServer({
      caseId: "C-2084",
      authorize: async (caseId) => allowed && caseId === "C-2084",
      loadWorkspace: async () => workspace,
      policies: {
        search: async () => [inputs().policy],
        exact: async (id, version) =>
          id === inputs().policy.id && version === inputs().policy.version
            ? inputs().policy
            : undefined,
      },
    });
    const client = new Client({ name: "case-test", version: "1.0.0" });
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    const revoke = () => {
      allowed = false;
    };
    const close = async () => {
      await client.close();
      await server.close();
    };
    return { client, workspace, revoke, close };
  };

  it("discovers and invokes real MCP tools against a fixed case snapshot", async () => {
    const { client, workspace, close } = await setup();
    try {
      const { tools } = await client.listTools();
      assert.equal(tools.length, 7);
      assert.ok(tools.every((tool) => tool.annotations?.readOnlyHint));
      workspace.evidence.transfers.length = 0;
      for (const [name, args] of [
        ["get_loan_schedule", {}],
        ["get_repayments", {}],
        ["find_unallocated_transfer", {}],
        ["get_statement_coverage", {}],
        ["get_statement_activity", {}],
        ["search_policy", { query: "overdue" }],
        [
          "get_policy_clause",
          { id: inputs().policy.id, version: inputs().policy.version },
        ],
      ] as const) {
        const result = await client.callTool({ name, arguments: args });
        assert.ok(!result.isError, name);
        assert.match(JSON.stringify(result.content), /C-2084/);
        if (name === "find_unallocated_transfer") {
          assert.match(JSON.stringify(result.content), /T-1/);
          assert.match(JSON.stringify(result.content), /unallocated/);
        }
        if (name === "get_repayments")
          assert.doesNotMatch(JSON.stringify(result.content), /T-1/);
        if (name === "get_statement_coverage")
          assert.match(JSON.stringify(result.content), /missing/);
      }
    } finally {
      await close();
    }
  });

  it("rejects foreign record IDs, mismatched versions and model-supplied case overrides", async () => {
    const { client, close } = await setup();
    try {
      for (const [name, args] of [
        ["get_loan_schedule", { loanId: "FOREIGN" }],
        ["find_unallocated_transfer", { accountId: "FOREIGN" }],
        ["get_statement_coverage", { caseId: "C-9999" }],
        ["get_policy_clause", { id: inputs().policy.id, version: "wrong" }],
      ]) {
        const result = await client.callTool({
          name: name as string,
          arguments: args as Record<string, unknown>,
        });
        assert.equal(result.isError, true);
      }
    } finally {
      await close();
    }
  });

  it("rechecks authorization on every call and bounds lookup count", async () => {
    const { client, revoke, close } = await setup();
    try {
      await client.callTool({ name: "get_loan_schedule", arguments: {} });
      revoke();
      const denied = await client.callTool({
        name: "get_loan_schedule",
        arguments: {},
      });
      assert.equal(denied.isError, true);
      assert.doesNotMatch(JSON.stringify(denied.content), /I-1/);
      for (let i = 0; i < 19; i++) {
        const result = await client.callTool({
          name: "get_loan_schedule",
          arguments: {},
        });
        assert.equal(result.isError, true);
        if (i === 18) assert.match(JSON.stringify(result.content), /limit/);
      }
    } finally {
      await close();
    }
  });

  it("refuses construction without case access or with a mismatched workspace", async () => {
    const context = {
      caseId: "C-9999",
      authorize: async () => false,
      loadWorkspace: async () => fixture(),
      policies: { search: async () => [], exact: async () => undefined },
    };
    await assert.rejects(createCaseEvidenceServer(context), /access denied/);
    await assert.rejects(
      createCaseEvidenceServer({ ...context, authorize: async () => true }),
      /access denied/,
    );
  });
});
