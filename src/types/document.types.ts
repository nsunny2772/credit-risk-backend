export interface DocumentUploadInput {
  type: string;
  metadata: unknown;
}

export interface CompleteDocumentUploadInput {
  type: string;
  documentId: string;
}
