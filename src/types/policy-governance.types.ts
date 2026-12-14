import type { PolicyVersionEntity } from "@src/entities/policyVersion.entity";
import type { DocumentContext } from "@models/document.model";

export interface PolicyDetailsSelection extends DocumentContext {
  policyVersionId: string;
}
export interface PolicyApplicabilityInput {
  policy: PolicyVersionEntity;
  versions: PolicyVersionEntity[];
  date: string;
  productCode?: string;
}
export interface PolicyStatusInput {
  policy: PolicyVersionEntity;
  versions: PolicyVersionEntity[];
  date: string;
  productCode?: string;
  metadataStatus?: string | null;
  processingStatus?: string;
}
