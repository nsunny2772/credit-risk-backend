import { v4 as uuid } from "uuid";

import { ParserName, PolicyElementType } from "@constants/extraction.constants";
import type {
  NormalizedDocument,
  PolicyElement,
  PolicyTable,
} from "@src/types/extraction.types";

export const sampleElement = (
  text: string,
  options: Partial<PolicyElement> = {},
): PolicyElement => {
  const id = options.id ?? uuid();
  return {
    id,
    type: PolicyElementType.TEXT,
    text,
    confidence: 99.9,
    pageNumber: 1,
    readingOrder: 0,
    sourceBlockType: "LAYOUT_TEXT",
    sourceBlockIds: [id + "-source"],
    geometry: {
      boundingBox: { left: 0.1, top: 0.1, width: 0.8, height: 0.1 },
      polygon: [],
    },
    sectionPath: [],
    table: null,
    repeatedFurniture: false,
    ...options,
  };
};
export const sampleDocument = (
  elements: PolicyElement[],
): NormalizedDocument => ({
  schemaVersion: 1,
  documentId: uuid(),
  sourceSha256: "a".repeat(64),
  pipelineVersion: "synthetic-textract-v1",
  parser: ParserName.AWS_TEXTRACT,
  parserVersion: "sample",
  pages: Array.from(
    { length: Math.max(...elements.map((element) => element.pageNumber)) },
    (_, index) => ({
      pageNumber: index + 1,
      elements: elements
        .map((element, readingOrder) => ({ ...element, readingOrder }))
        .filter((element) => element.pageNumber === index + 1),
    }),
  ),
});
export const sampleTable = (rows = 3): PolicyTable => ({
  rows,
  columns: 3,
  cells: Array.from({ length: rows }, (_, row) =>
    [
      row === 0 ? "Grade" : String.fromCharCode(64 + row),
      row === 0 ? "Score" : row === 1 ? "750" : "700",
      row === 0 ? "Maximum DTI" : row === 1 ? "40%" : "35%",
    ].map((text, column) => ({
      blockId: `cell-${row}-${column}`,
      row,
      column,
      rowSpan: 1,
      columnSpan: 1,
      text,
      confidence: 99.9,
      geometry: {
        boundingBox: { left: 0.1, top: 0.1, width: 0.3, height: 0.05 },
        polygon: [],
      },
      columnHeader: row === 0,
      merged: false,
      childBlockIds: [],
    })),
  ).flat(),
});
