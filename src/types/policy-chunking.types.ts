export interface PolicyChunk {
  chunkIndex: number;
  documentId: string;
  sourceSha256: string;
  pageStart: number;
  pageEnd: number;
  section: string | null;
  text: string;
}

export interface PolicyChunkingReport {
  schemaVersion: number;
  documentId: string;
  sourceSha256: string;
  pageCount: number;
  chunkCount: number;
  maxSectionSize: number;
  fallbackChunkSize: number;
  fallbackOverlap: number;
  artifactKey: string;
  artifactSha256: string;
}

export interface PolicyChunkSourcePage {
  page: number;
  text: string;
  blocks: { type: string; lines?: { text: string }[] }[];
}

export interface PolicyChunkSpan {
  start: number;
  end: number;
  page: number;
}

export interface PolicyChunkStreamInput {
  source: ReturnType<
    typeof import("@services/policy-artifacts.service").readPolicyChunkSource
  >;
  counts: { chunks: number };
  documentId: string;
  sourceSha256: string;
  pageCount: number;
}

export interface PolicyChunkingDependencies {
  repository: import("@repositories/document.repository").DocumentRepository;
  bucket: string;
  region: string;
}
