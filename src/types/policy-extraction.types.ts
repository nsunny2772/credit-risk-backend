import type { PolicyPageRange } from "@src/types/policy-classification.types";

export interface PolicyRangeJob {
  documentId: string;
  rangeIndex: number;
  generation: number;
}

export interface PolicyExtractedPage {
  page: number;
  core: boolean;
  text: string;
  blocks: import("@src/types/policy-classification.types").PdfTextBlock[];
}

export interface PolicyRangeResult {
  schemaVersion: number;
  documentId: string;
  sourceSha256: string;
  rangeIndex: number;
  coreRange: PolicyPageRange;
  pages: PolicyExtractedPage[];
}

export interface ExtractPolicyRangeInput {
  content: Buffer;
  pageCount: number;
  rangeIndex: number;
  range: PolicyPageRange;
}

export interface PolicyRangeArtifactsInput {
  bucket: string;
  region: string;
  sourceKey: string;
  sourceSha256: string;
}

export interface SavePolicyArtifactInput {
  bucket: string;
  region: string;
  key: string;
  body: string;
}
