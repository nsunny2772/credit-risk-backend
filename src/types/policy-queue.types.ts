export interface PolicyInspectionJob {
  documentId: string;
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

export type PdfInspectionMessage =
  PdfInspectionProgress | PdfInspectionResult | PdfInspectionFailure;

export interface PdfInspectionInput {
  content: Buffer;
  onProgress: (progress: PdfInspectionProgress) => Promise<void>;
}
