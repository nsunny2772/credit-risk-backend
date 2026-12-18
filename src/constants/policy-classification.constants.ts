export enum PolicyPageLabel {
  TEXT = "text",
  IMAGE = "image",
  TABLE_CANDIDATE = "table_candidate",
  COMPLEX_LAYOUT = "complex_layout",
  GRAPHICS = "graphics",
  MIXED = "mixed",
  BLANK = "blank",
}

export const POLICY_CLASSIFICATION = {
  MANIFEST_VERSION: 1,
  RANGE_PAGES: 50,
  MESSAGE_PAGES: 128,
  ROW_TOLERANCE: 3,
  COLUMN_TOLERANCE: 12,
  MIN_ALIGNED_ROWS: 3,
  MIN_COLUMNS: 3,
  MAX_LINES_PER_PAGE: 5000,
} as const;
