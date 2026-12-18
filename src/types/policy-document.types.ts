export interface PolicyUploadInput {
  metadata: unknown;
}

export interface PolicyUploadMetadata {
  originalName: string;
  fileSize: number;
  sha256: string;
}

export interface PolicyUploadLocation {
  key: string;
  fileSize: number;
  sha256: string;
}

export interface PolicyDocumentStorage {
  bucket: string;
  createUploadUrl: (input: PolicyUploadLocation) => Promise<string>;
  verifyUpload: (input: PolicyUploadLocation) => Promise<void>;
}
