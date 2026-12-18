import { z } from "zod";

import type { BorrowerExtractionJob } from "@src/types/borrower-extraction.types";

export const borrowerExtractionJobSchema = z
  .object({ runId: z.uuid() })
  .strict();
export const borrowerExtractionJobId = ({ runId }: BorrowerExtractionJob) =>
  `borrower-extraction-${runId}`;
