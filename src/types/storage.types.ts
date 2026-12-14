import type { S3Client } from "@aws-sdk/client-s3";

import type { Config } from "@config";

export interface UploadObjectInput {
  key: string;
  contentType: string;
  byteSize: number;
  sha256: string;
  metadata: Record<string, string>;
}
export interface ObjectMetadata {
  byteSize: number;
  contentType: string;
  checksumSha256?: string;
  metadata: Record<string, string>;
}
export interface ObjectStorageService {
  configured: boolean;
  namespace: string;
  createPresignedUploadUrl: (
    input: UploadObjectInput,
  ) => Promise<PresignedUpload>;
  createPresignedDownloadUrl: (
    input: DownloadObjectInput,
  ) => Promise<PresignedDownload>;
  getObjectMetadata: (key: string) => Promise<ObjectMetadata | undefined>;
  objectExists: (key: string) => Promise<boolean>;
  writeObject: (input: WriteObjectInput) => Promise<void>;
  readObject: (input: ReadObjectInput) => Promise<Buffer>;
  deleteObject: (key: string) => Promise<void>;
}

export interface ReadObjectInput {
  key: string;
  maxBytes: number;
}

export interface S3StorageDependencies {
  config: Config;
  client?: S3Client;
}

export interface DownloadObjectInput {
  disposition?: "inline" | "attachment";
  key: string;
  fileName: string;
}
export interface PresignedDownload {
  url: string;
  expiresAt: string;
}
export interface PresignedUpload {
  url: string;
  headers: Record<string, string>;
  expiresIn: number;
}

export interface WriteObjectInput extends UploadObjectInput {
  body: Buffer;
}

export interface PolicyDocumentKeyInput {
  policyId: string;
  versionId: string;
}
