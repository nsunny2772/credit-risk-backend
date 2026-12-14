import { z } from "zod";

import { METADATA_FIELDS } from "@constants/policy-metadata.constants";

export const metadataReviewSchema = z
  .object({
    revision: z.number().int().min(0),
    corrections: z.partialRecord(
      z.enum(METADATA_FIELDS),
      z.string().trim().min(1).max(200).nullable(),
    ),
    reason: z.string().trim().min(10).max(1000),
    confirmExtraction: z.boolean(),
  })
  .strict();
