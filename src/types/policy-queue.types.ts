import type { PolicyPageClassification } from "@src/types/policy-classification.types";

export interface PolicyInspectionJob {
  documentId: string;
  rangeIndex?: number;
  generation?: number;
}

export interface PdfInspectionProgress {
  type: "progress";
  pageCount: number;
  processedPages: number;
}

export interface PdfInspectionResult {
  type: "complete";
  pageCount: number;
  pagesWithText: number;
}

export interface PdfInspectionFailure {
  type: "failed";
  reason: "INVALID_PDF" | "PASSWORD_PROTECTED" | "EMPTY_PDF";
}

export interface PdfInspectionPages {
  type: "pages";
  pages: PolicyPageClassification[];
}

export interface ClassifiedPdfInspectionResult extends PdfInspectionResult {
  pages: PolicyPageClassification[];
}

export type PdfInspectionMessage =
  | PdfInspectionProgress
  | PdfInspectionResult
  | PdfInspectionFailure
  | PdfInspectionPages;

export interface PdfInspectionInput {
  content: Buffer;
  onProgress: (progress: PdfInspectionProgress) => Promise<void>;
}

export interface PdfWorkerInput {
  workerFile: string;
  data: unknown;
}
