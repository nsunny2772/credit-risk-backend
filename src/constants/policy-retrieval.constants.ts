export const POLICY_RETRIEVAL = {
  DEFAULT_TOP_K: 5,
  MAX_TOP_K: 20,
  MAX_CANDIDATES: 20000,
} as const;

export const RETRIEVAL_ERRORS = {
  INVALID: {
    code: "INVALID_POLICY_QUERY",
    message: "Provide a query, policy version, product and assessment date",
  },
  UNAVAILABLE: {
    code: "POLICY_INDEX_UNAVAILABLE",
    message:
      "No eligible completed policy index is available for this version and embedding profile",
  },
  TOO_LARGE: {
    code: "POLICY_INDEX_TOO_LARGE",
    message: "This policy index exceeds the configured exact-search limit",
  },
} as const;
