import { z } from "zod";

import type { AssessmentJob } from "@src/types/underwriting-assessment.types";

export const assessmentJobSchema = z
  .object({ assessmentId: z.uuid() })
  .strict();
export const assessmentJobId = ({ assessmentId }: AssessmentJob) =>
  `underwriting-assessment-${assessmentId}`;
