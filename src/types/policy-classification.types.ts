import type { PolicyPageLabel } from "@constants/policy-classification.constants";

export interface PdfTextLine {
  x: number;
  y: number;
  text: string;
}

export interface PdfTextBlock {
  type: string;
  lines?: PdfTextLine[];
}

export interface PdfStructuredPage {
  blocks: PdfTextBlock[];
}

export interface PolicyPageClassification {
  page: number;
  labels: PolicyPageLabel[];
  imageCount: number;
  vectorCount: number;
  textBlockCount: number;
  layoutAnalysisTruncated: boolean;
}

export interface PolicyPageRange {
  firstPage: number;
  lastPage: number;
}

export interface PolicyInspectionManifest {
  schemaVersion: number;
  documentId: string;
  sourceSha256: string;
  pageCount: number;
  pages: PolicyPageClassification[];
  ranges: PolicyPageRange[];
}

export interface SavePolicyManifestInput {
  bucket: string;
  region: string;
  sourceKey: string;
  manifest: PolicyInspectionManifest;
}

export interface ClassifyPolicyPageInput {
  page: number;
  structured: PdfStructuredPage;
  vectorCount: number;
}
