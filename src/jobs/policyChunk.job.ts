import { z } from "zod";

import { JobType } from "@constants/job.constants";
import { policyDocumentJobSchema } from "@src/jobs/policyDocument.job";
import type { ChunkJob } from "@src/types/chunking.types";

export const policyChunkJobSchema = policyDocumentJobSchema
  .extend({
    extractionId: z.uuid(),
    runId: z.uuid(),
    chunkingVersion: z
      .string()
      .regex(/^policy-structure-v[1-9][0-9]*-[a-f0-9]{16}$/),
  })
  .strict();
export const policyChunkJobId = ({
  tenantId,
  runId,
}: Pick<ChunkJob, "tenantId" | "runId">) =>
  `${JobType.CHUNK_POLICY_DOCUMENT}-${tenantId}-${runId}`;
