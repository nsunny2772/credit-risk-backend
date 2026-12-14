import { z } from "zod";

import { JobType } from "@constants/job.constants";
import type { EmbeddingJob } from "@src/types/policy-embedding.types";

export const policyEmbeddingJobSchema = z
  .object({ tenantId: z.uuid(), runId: z.uuid() })
  .strict();
export const policyEmbeddingJobId = ({ tenantId, runId }: EmbeddingJob) =>
  `${JobType.EMBED_POLICY_CHUNKS}-${tenantId}-${runId}`;
