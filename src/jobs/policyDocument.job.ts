import { z } from "zod";

import { JobType } from "@constants/job.constants";
import type { ProcessPolicyDocumentJob } from "@src/types/job.types";

export const policyDocumentJobSchema = z
  .object({
    tenantId: z.string().uuid(),
    policyId: z.string().uuid(),
    policyVersionId: z.string().uuid(),
    documentId: z.string().uuid(),
  })
  .strict();
export const policyDocumentJobId = ({
  tenantId,
  policyVersionId,
}: Pick<ProcessPolicyDocumentJob, "tenantId" | "policyVersionId">) =>
  `${JobType.PROCESS_POLICY_DOCUMENT}-${tenantId}-${policyVersionId}`;
