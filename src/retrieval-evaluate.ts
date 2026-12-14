import { readFile } from "node:fs/promises";

import { z } from "zod";

const schema = z.object({
  reviewedBy: z.string().trim().min(1),
  reviewedAt: z.iso.datetime(),
  datasetVersion: z.string().trim().min(1),
  embeddingProfile: z.string().regex(/^[a-f0-9]{64}$/),
  judgments: z
    .array(
      z.object({
        id: z.string().min(1),
        organizationId: z.uuid(),
        policyVersionId: z.uuid(),
        question: z.string().min(1),
        expectedSource: z.object({
          clause: z.string().min(1),
          page: z.number().int().positive(),
        }),
        relevantChunkIds: z
          .array(z.uuid())
          .min(1)
          .refine((ids) => new Set(ids).size === ids.length),
        retrievedChunkIds: z
          .array(z.uuid())
          .refine((ids) => new Set(ids).size === ids.length),
        latencyMs: z.number().finite().nonnegative(),
      }),
    )
    .min(1)
    .max(10000)
    .refine((rows) => new Set(rows.map((row) => row.id)).size === rows.length),
});
const file = process.argv[2];
if (!file)
  throw new Error(
    "Provide a reviewed retrieval-judgment JSON file; this command does not call providers",
  );
const bytes = await readFile(file);
if (bytes.length > 10000000) throw new Error("Evaluation file exceeds 10 MB");
const dataset = schema.parse(JSON.parse(bytes.toString("utf8")));
const rows = dataset.judgments;
const recall = (k: number) =>
  rows.reduce(
    (sum, row) =>
      sum +
      row.retrievedChunkIds
        .slice(0, k)
        .filter((id) => row.relevantChunkIds.includes(id)).length /
        row.relevantChunkIds.length,
    0,
  ) / rows.length;
const mrr =
  rows.reduce((sum, row) => {
    const rank = row.retrievedChunkIds.findIndex((id) =>
      row.relevantChunkIds.includes(id),
    );
    return sum + (rank < 0 ? 0 : 1 / (rank + 1));
  }, 0) / rows.length;
const latencies = rows
  .map((row) => row.latencyMs)
  .sort((left, right) => left - right);
console.log(
  JSON.stringify(
    {
      datasetVersion: dataset.datasetVersion,
      embeddingProfile: dataset.embeddingProfile,
      questions: rows.length,
      recallAt1: recall(1),
      recallAt3: recall(3),
      recallAt5: recall(5),
      mrr,
      meanLatencyMs:
        latencies.reduce((sum, value) => sum + value, 0) / rows.length,
      p95LatencyMs: latencies[Math.ceil(rows.length * 0.95) - 1],
      failures: rows
        .filter(
          (row) =>
            !row.retrievedChunkIds
              .slice(0, 5)
              .some((id) => row.relevantChunkIds.includes(id)),
        )
        .map((row) => row.id),
    },
    null,
    2,
  ),
);
