export const POLICY_CHUNKING = {
  JOB: "chunk-policy",
  VERSION: 1,
  MAX_SECTION_SIZE: 24000,
  FALLBACK_CHUNK_SIZE: 12000,
  FALLBACK_OVERLAP: 150,
  PROGRESS_END: 75,
} as const;

export const POLICY_CHUNKING_ERRORS = {
  INVALID_SOURCE: "The assembled policy artifact is invalid or incomplete.",
  INVALID_CHUNKS: "Policy chunk coverage could not be verified.",
} as const;
