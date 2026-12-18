export const POLICY_CHUNKING = {
  JOB: "chunk-policy",
  VERSION: 1,
  CHUNK_SIZE: 1000,
  CHUNK_OVERLAP: 150,
  WINDOW_SIZE: 16000,
  PROGRESS_END: 75,
} as const;

export const POLICY_CHUNKING_ERRORS = {
  INVALID_SOURCE: "The assembled policy artifact is invalid or incomplete.",
  INVALID_CHUNKS: "Policy chunk coverage could not be verified.",
} as const;
