export enum ChunkType {
  TEXT = "TEXT",
  LIST = "LIST",
  TABLE = "TABLE",
}
export enum ChunkRunStatus {
  PENDING = "PENDING",
  CHUNKING = "CHUNKING",
  CHUNKED = "CHUNKED",
  FAILED = "FAILED",
}
export const CHUNKING_VERSION = "policy-structure-v1";
export const TOKENIZER_VERSION = "js-tiktoken@1.0.21:cl100k_base";
export const MAX_CHUNKS = 10000;
export const CHUNK_ERRORS = {
  INVALID_QUERY: {
    code: "INVALID_CHUNK_QUERY",
    message: "Select a valid chunk run and cursor",
  },
  INVALID_REQUEST: {
    code: "INVALID_CHUNK_REQUEST",
    message: "Chunk requests accept an empty body",
  },
  INVALID: {
    code: "CHUNK_INVALID",
    message: "Policy chunks failed structural, size or source validation",
  },
  INELIGIBLE: {
    code: "CHUNK_INELIGIBLE",
    message: "Only a complete, parsed policy extraction can be chunked",
  },
  STALE: {
    code: "CHUNK_ATTEMPT_EXPIRED",
    message: "The chunking attempt is no longer current",
  },
  UNAVAILABLE: {
    code: "CHUNK_UNAVAILABLE",
    message: "Chunk processing is temporarily unavailable",
  },
  NOT_FOUND: {
    code: "CHUNKS_NOT_FOUND",
    message: "The requested chunk run is not available",
  },
} as const;
