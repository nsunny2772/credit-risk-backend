export enum EmbeddingStatus {
  PENDING = "PENDING",
  EMBEDDING = "EMBEDDING",
  EMBEDDED = "EMBEDDED",
  FAILED = "FAILED",
}
export enum EmbeddingInputType {
  DOCUMENT = "search_document",
  QUERY = "search_query",
}
export const EMBEDDING_ERRORS = {
  NOT_CONFIGURED: {
    code: "POLICY_EMBEDDING_NOT_CONFIGURED",
    message:
      "Configure an approved embedding provider, model, revision, dimensions and key",
  },
  INVALID: {
    code: "POLICY_EMBEDDING_INVALID",
    message: "Embedding input or provider output is invalid",
  },
  INELIGIBLE: {
    code: "POLICY_EMBEDDING_INELIGIBLE",
    message:
      "Select the current accepted, completed chunk run for this policy document",
  },
  UNAVAILABLE: {
    code: "POLICY_EMBEDDING_UNAVAILABLE",
    message: "The embedding provider is temporarily unavailable",
  },
  PERMANENT: {
    code: "POLICY_EMBEDDING_PERMANENT",
    message:
      "Embedding configuration or provider authorization requires correction",
  },
  STALE: {
    code: "POLICY_EMBEDDING_STALE",
    message: "The embedding attempt is no longer current",
  },
  NOT_FOUND: {
    code: "POLICY_EMBEDDING_NOT_FOUND",
    message: "The embedding run is not available",
  },
} as const;

export const TITAN_EMBEDDING_MODEL = "amazon.titan-embed-text-v2:0";
export const TITAN_EMBEDDING_DIMENSIONS = [256, 512, 1024] as const;
