import { z } from "zod";

export const citationSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("record"),
      collection: z.enum([
        "accounts",
        "loans",
        "instalments",
        "repayments",
        "transfers",
        "statements",
        "transactions",
      ]),
      recordId: z.string().min(1).max(200),
      sourceRef: z.string().max(500).nullable(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("policy"),
      policyVersionId: z.string().min(1).max(200),
      version: z.string().min(1).max(500),
      clauseRef: z.string().min(1).max(500),
      contentSha256: z.string().regex(/^[a-f0-9]{64}$/),
    })
    .strict(),
]);

export const findingsSchema = z
  .object({
    findings: z
      .array(
        z
          .object({
            summary: z.string().min(1).max(2000),
            conclusion: z.enum([
              "observation",
              "needs_verification",
              "inconclusive",
            ]),
            citations: z.array(citationSchema).max(20),
            openQuestions: z.array(z.string().min(1).max(500)).max(10),
            followUp: z
              .object({
                to: z.enum(["repayment", "cash_flow"]),
                question: z.string().min(1).max(500),
              })
              .strict()
              .optional(),
          })
          .strict(),
      )
      .min(1)
      .max(10),
  })
  .strict();

export type InvestigationCitation = z.infer<typeof citationSchema>;
export type AgentFindings = z.infer<typeof findingsSchema>["findings"];

export interface AgentToolTrace {
  name: string;
  arguments: Record<string, unknown>;
  result: unknown;
}

export type AgentName = "repayment" | "cash_flow";
export interface AgentAttempt {
  id: string;
  agent: AgentName;
  status: "queued" | "running" | "completed" | "failed";
  model: string;
  startedAt: string | null;
  completedAt: string | null;
  findings: (AgentFindings[number] & { id: string })[];
  error: { code: string; message: string; retryable: boolean } | null;
  toolCalls: number;
}
export interface InvestigationRun {
  id: string;
  caseId: string;
  createdAt: string;
  completedAt: string | null;
  inputs: Pick<
    import("@src/types/legacy/borrower.types").BorrowerWorkspace,
    "borrower" | "evidence"
  >;
  agents: Record<AgentName, AgentAttempt>;
  followUp: {
    from: AgentName;
    to: AgentName;
    question: string;
    triggeringFindingId: string;
  } | null;
}
export interface StoredInvestigation {
  run: InvestigationRun;
  retries: Record<string, { agent: AgentName; failedAttemptId: string }>;
}
