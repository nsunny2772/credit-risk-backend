import { z } from "zod";

import type { BorrowerExtractionJob } from "@src/types/borrower-extraction.types";

export const borrowerExtractionJobSchema = z
  .object({ tenantId: z.uuid(), runId: z.uuid() })
  .strict();
export const borrowerExtractionJobId = ({
  tenantId,
  runId,
}: BorrowerExtractionJob) => `borrower-extraction-${tenantId}-${runId}`;
