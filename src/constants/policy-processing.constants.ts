export enum PolicyProcessingStatus {
  PENDING = "pending",
  PROCESSING = "processing",
  COMPLETED = "completed",
  FAILED = "failed",
}

export enum PolicyProcessingStep {
  VALIDATION = "validation",
  INSPECTION = "inspection",
  EXTRACTION = "extraction",
  CHUNKING = "chunking",
  EMBEDDING = "embedding",
  INDEX_VERIFICATION = "index_verification",
  PUBLISHING = "publishing",
  ASSEMBLY = "assembly",
}
