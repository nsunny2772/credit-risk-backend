import { z } from "zod";

import { policyDocumentJobSchema } from "@src/jobs/policyDocument.job";
import { POLICY_METADATA_VERSION } from "@constants/policy-metadata.constants";
import type { MetadataJob } from "@src/types/policy-metadata.types";

export const policyMetadataJobSchema = policyDocumentJobSchema
  .extend({ metadataVersion: z.literal(POLICY_METADATA_VERSION) })
  .strict();
export const policyMetadataJobId = (input: MetadataJob) =>
  `POLICY_METADATA-${input.tenantId}-${input.documentId}-${input.metadataVersion}`;
