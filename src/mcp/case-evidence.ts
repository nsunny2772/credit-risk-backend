import { McpServer, type CallToolResult } from "@modelcontextprotocol/server";
import { z } from "zod";

import createCaseEvidenceService, {
  type CaseEvidenceContext,
} from "@services/case-evidence.service";
import { AppError } from "@utils/app-error";

export const createCaseEvidenceServer = async (
  context: CaseEvidenceContext,
) => {
  const evidence = await createCaseEvidenceService(context);
  const server = new McpServer({
    name: "credit-risk-case-evidence",
    version: "1.0.0",
  });
  let calls = 0;

  const result = async (
    read: () => Promise<unknown>,
  ): Promise<CallToolResult> => {
    if (++calls > 20)
      return {
        isError: true,
        content: [{ type: "text", text: "Tool call limit reached" }],
      };
    try {
      const data = await read();
      const payload = {
        caseId: evidence.caseId,
        assessmentDate: evidence.assessmentDate,
        data,
      };
      return { content: [{ type: "text", text: JSON.stringify(payload) }] };
    } catch (error) {
      return {
        isError: true,
        content: [
          {
            type: "text",
            text:
              error instanceof AppError
                ? error.message
                : "Evidence lookup unavailable",
          },
        ],
      };
    }
  };

  const annotations = {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: false,
  };
  const id = z.string().min(1).max(200);

  server.registerTool(
    "get_loan_schedule",
    {
      description:
        "Read scheduled instalments for the authorized case. Optional loan ID must belong to the case.",
      inputSchema: z.object({ loanId: id.optional() }).strict(),
      annotations,
    },
    ({ loanId }) => result(() => evidence.schedule(loanId)),
  );

  server.registerTool(
    "get_repayments",
    {
      description:
        "Read posted, verified repayments from the case snapshot. Unallocated transfers are excluded.",
      inputSchema: z.object({ instalmentId: id.optional() }).strict(),
      annotations,
    },
    ({ instalmentId }) => result(() => evidence.repayments(instalmentId)),
  );

  server.registerTool(
    "find_unallocated_transfer",
    {
      description:
        "Read unallocated transfers. A candidate match requires analyst verification and is never a repayment.",
      inputSchema: z.object({ accountId: id.optional() }).strict(),
      annotations,
    },
    ({ accountId }) => result(() => evidence.transfers(accountId)),
  );

  server.registerTool(
    "get_statement_coverage",
    {
      description:
        "Read expected account statement periods and verification status, including missing periods.",
      inputSchema: z.object({ accountId: id.optional() }).strict(),
      annotations,
    },
    ({ accountId }) => result(() => evidence.coverage(accountId)),
  );

  server.registerTool(
    "get_statement_activity",
    {
      description:
        "Read transactions from verified statement periods only. Missing coverage means unknown activity, not zero.",
      inputSchema: z.object({ accountId: id.optional() }).strict(),
      annotations,
    },
    ({ accountId }) => result(() => evidence.activity(accountId)),
  );

  server.registerTool(
    "search_policy",
    {
      description:
        "Search curated policy references with citations and scope. Retrieval does not approve an executable rule.",
      inputSchema: z
        .object({ query: z.string().trim().min(1).max(500) })
        .strict(),
      annotations,
    },
    ({ query }) => result(() => evidence.searchPolicy(query)),
  );

  server.registerTool(
    "get_policy_clause",
    {
      description:
        "Load a policy clause by exact ID and version. Preserve its hash, scope and configuration status.",
      inputSchema: z
        .object({ id, version: z.string().min(1).max(500) })
        .strict(),
      annotations,
    },
    ({ id, version }) => result(() => evidence.policyClause(id, version)),
  );

  return server;
};
