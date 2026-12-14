import { z } from "zod";

export const underwritingFindingSchema = z
  .object({
    category: z.enum(["observation", "evidence_gap", "policy_observation"]),
    summary: z.string().trim().min(1).max(2000),
    references: z
      .array(
        z
          .object({
            type: z.enum(["application", "metric", "document", "policy"]),
            id: z.uuid(),
            quote: z.string().min(1).max(2000).optional(),
          })
          .strict(),
      )
      .max(10),
  })
  .strict()
  .refine(
    (finding) =>
      finding.category === "evidence_gap" || finding.references.length > 0,
  );
export const underwritingAgentResultSchema = z
  .object({ findings: z.array(underwritingFindingSchema).max(15) })
  .strict();
