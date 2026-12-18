import type { PolicyRangeArtifactsInput } from "@src/types/policy-extraction.types";

export interface PolicyAssemblyInput extends PolicyRangeArtifactsInput {
  documentId: string;
  pageCount: number;
}

export interface PolicyAssemblyReport {
  schemaVersion: number;
  documentId: string;
  sourceSha256: string;
  pageCount: number;
  rangeCount: number;
  artifactKey: string;
  artifactSha256: string;
  pagesWithoutNativeText: number;
}

export interface PolicyAssemblyJob {
  documentId: string;
  generation: number;
}

export interface PolicyAssemblyOutputInput {
  bucket: string;
  region: string;
  key: string;
  pages: AsyncIterable<Buffer>;
}
