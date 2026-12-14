import { setTimeout as delay } from "node:timers/promises";

export const installGrokTransportDouble = (
  settings: () => { failCashFlow: boolean; followUp: boolean; delayMs: number },
) => {
  const original = globalThis.fetch;
  const calls: { agent: string; name: string }[] = [];
  globalThis.fetch = async (target, init) => {
    if (String(target) !== "https://api.x.ai/v1/responses")
      return original(target, init);
    const control = settings();
    const body = JSON.parse(String(init?.body));
    const cash = body.instructions.includes("You are the cash-flow agent");
    if (cash && control.failCashFlow)
      return new Response("Explicit synthetic model-double failure", {
        status: 503,
      });
    const outputs = (body.input as Record<string, unknown>[]).filter(
      (row) => row.type === "function_call_output",
    );
    if (!outputs.length && control.delayMs)
      await delay(control.delayMs, undefined, {
        signal: init?.signal ?? undefined,
      });
    const read = (name: string) => {
      const output = outputs.find((row) => row.call_id === name);
      if (!output) throw new Error("Model double requires actual tool output");
      return JSON.parse(JSON.parse(String(output.output)).content[0].text).data;
    };
    const plan = cash
      ? [
          "get_statement_coverage",
          "get_statement_activity",
          "search_policy",
          "get_policy_clause",
        ]
      : [
          "get_loan_schedule",
          "get_repayments",
          "find_unallocated_transfer",
          "search_policy",
          "get_policy_clause",
        ];
    const name = plan[outputs.length] ?? "submit_findings";
    let args: unknown = {};
    if (name === "search_policy") args = { query: "term loan" };
    if (name === "get_policy_clause") {
      const policy = read("search_policy").find(
        (row: { issuer: string }) => row.issuer === "RBI",
      );
      if (!policy) throw new Error("No retrieved RBI source for model double");
      args = { id: policy.id, version: policy.version };
    }
    if (name === "submit_findings") {
      const rows = read(
        cash ? "get_statement_coverage" : "find_unallocated_transfer",
      ) as {
        id: string;
        status: string;
        sourceRef: string | null;
        period?: string;
        amountPaise?: string;
        accountId?: string;
      }[];
      const source = cash
        ? (rows.find((row) => row.status === "missing") ??
          [...rows].sort((a, b) =>
            (b.period ?? "").localeCompare(a.period ?? ""),
          )[0])
        : rows.find((row) => row.status === "unallocated");
      if (!source)
        throw new Error("Model double cannot invent absent evidence");
      const policy = read("get_policy_clause");
      const missing = source.status === "missing";
      const period = source.period
        ? new Intl.DateTimeFormat("en-IN", {
            month: "long",
            year: "numeric",
            timeZone: "UTC",
          }).format(new Date(source.period))
        : "";
      args = {
        findings: [
          {
            summary: cash
              ? missing
                ? `${period} statement missing; cash-flow activity is unknown`
                : `Verified ${period} statement available for cash-flow review`
              : `₹${(Number(source.amountPaise) / 100).toLocaleString("en-IN")} transfer found; allocation needs verification`,
            conclusion: cash && !missing ? "observation" : "needs_verification",
            citations: [
              {
                kind: "record",
                collection: cash ? "statements" : "transfers",
                recordId: source.id,
                sourceRef: source.sourceRef ?? null,
              },
              {
                kind: "policy",
                policyVersionId: policy.id,
                version: policy.version,
                clauseRef: policy.clauseRef,
                contentSha256: policy.contentSha256,
              },
            ],
            openQuestions:
              cash && !missing
                ? []
                : ["Can the analyst verify the supporting evidence?"],
            ...(!cash && control.followUp
              ? {
                  followUp: {
                    to: "cash_flow",
                    question: `Check statement coverage for account ${source.accountId} receiving the unallocated transfer`,
                  },
                }
              : {}),
          },
        ],
      };
    }
    calls.push({ agent: cash ? "cash_flow" : "repayment", name });
    return new Response(
      JSON.stringify({
        status: "completed",
        output: [
          {
            type: "function_call",
            call_id: name,
            name,
            arguments: JSON.stringify(args),
          },
        ],
      }),
    );
  };
  const restore = () => {
    globalThis.fetch = original;
  };
  return { calls, restore };
};
