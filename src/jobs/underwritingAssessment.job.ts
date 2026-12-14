import { z } from "zod";

import type { AssessmentJob } from "@src/types/underwriting-assessment.types";

export const assessmentJobSchema = z
  .object({ tenantId: z.uuid(), assessmentId: z.uuid() })
  .strict();
export const assessmentJobId = ({ tenantId, assessmentId }: AssessmentJob) =>
  `underwriting-assessment-${tenantId}-${assessmentId}`;
