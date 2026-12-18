import {
  POLICY_CLASSIFICATION,
  PolicyPageLabel,
} from "@constants/policy-classification.constants";
import type {
  ClassifyPolicyPageInput,
  PolicyPageClassification,
  PolicyPageRange,
} from "@src/types/policy-classification.types";

export const classifyPolicyPage = ({
  page,
  structured,
  vectorCount,
}: ClassifyPolicyPageInput): PolicyPageClassification => {
  const textBlocks = structured.blocks.filter(
    (block) =>
      block.type === "text" && block.lines?.some((line) => line.text.trim()),
  );
  const imageCount = structured.blocks.filter(
    (block) => block.type === "image",
  ).length;
  const rows = new Map<number, Set<number>>();
  let lineCount = 0;
  for (const block of textBlocks) {
    for (const line of block.lines ?? []) {
      if (++lineCount > POLICY_CLASSIFICATION.MAX_LINES_PER_PAGE) break;
      if (!line.text.trim()) continue;
      const row = Math.round(line.y / POLICY_CLASSIFICATION.ROW_TOLERANCE);
      const column = Math.round(
        line.x / POLICY_CLASSIFICATION.COLUMN_TOLERANCE,
      );
      const columns = rows.get(row) ?? new Set<number>();
      columns.add(column);
      rows.set(row, columns);
    }
    if (lineCount > POLICY_CLASSIFICATION.MAX_LINES_PER_PAGE) break;
  }
  const alignedRows = [...rows.values()].filter((columns) => columns.size >= 2);
  const tableCandidate =
    alignedRows.filter(
      (columns) => columns.size >= POLICY_CLASSIFICATION.MIN_COLUMNS,
    ).length >= POLICY_CLASSIFICATION.MIN_ALIGNED_ROWS;
  const labels: PolicyPageLabel[] = [];
  if (textBlocks.length) labels.push(PolicyPageLabel.TEXT);
  if (imageCount) labels.push(PolicyPageLabel.IMAGE);
  if (tableCandidate) labels.push(PolicyPageLabel.TABLE_CANDIDATE);
  if (alignedRows.length >= POLICY_CLASSIFICATION.MIN_ALIGNED_ROWS)
    labels.push(PolicyPageLabel.COMPLEX_LAYOUT);
  if (vectorCount) labels.push(PolicyPageLabel.GRAPHICS);
  if (textBlocks.length && (imageCount || vectorCount))
    labels.push(PolicyPageLabel.MIXED);
  if (!textBlocks.length && !imageCount && !vectorCount)
    labels.push(PolicyPageLabel.BLANK);
  return {
    page,
    labels,
    imageCount,
    vectorCount,
    textBlockCount: textBlocks.length,
    layoutAnalysisTruncated:
      lineCount > POLICY_CLASSIFICATION.MAX_LINES_PER_PAGE,
  };
};

export const partitionPolicyPages = (pageCount: number): PolicyPageRange[] => {
  const ranges: PolicyPageRange[] = [];
  for (
    let firstPage = 1;
    firstPage <= pageCount;
    firstPage += POLICY_CLASSIFICATION.RANGE_PAGES
  ) {
    ranges.push({
      firstPage,
      lastPage: Math.min(
        pageCount,
        firstPage + POLICY_CLASSIFICATION.RANGE_PAGES - 1,
      ),
    });
  }
  return ranges;
};
