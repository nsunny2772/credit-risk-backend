import { z } from "zod";

import { JobType } from "@constants/job.constants";
import type { EmbeddingJob } from "@src/types/policy-embedding.types";

export const policyEmbeddingJobSchema = z
  .object({ runId: z.uuid() })
  .strict();
export const policyEmbeddingJobId = ({ runId }: EmbeddingJob) =>
  `${JobType.EMBED_POLICY_CHUNKS}-${runId}`;
