export const POLICY_ASSEMBLY = {
  JOB: "assemble-policy",
  VERSION: 1,
  PROGRESS_END: 60,
  PART_BYTES: 8 * 1024 * 1024,
  MAX_PARTS: 10000,
} as const;

export const POLICY_ASSEMBLY_ERRORS = {
  INVALID_RANGE: "An extracted range does not match the policy manifest.",
  INCOMPLETE_PAGES: "The extracted document has missing or duplicate pages.",
  BOUNDARY_CONFLICT: "Overlapping page results disagree.",
  NATIVE_TEXT_MISSING:
    "Nonblank pages lack native text and require extraction review.",
} as const;
