import { createHash } from "node:crypto";

import type { Block } from "@aws-sdk/client-textract";

import {
  ParserName,
  PolicyElementType,
  ExtractionWarningCode,
  MAX_WARNINGS,
  EXTRACTION_ERRORS,
} from "@constants/extraction.constants";
import { ProcessingStatus } from "@constants/job.constants";
import type {
  NormalizeTextractInput,
  NormalizeTextractResult,
  PolicyElement,
  PolicyTable,
  ExtractionWarning,
  BlockGeometryInput,
  BlockRelationsInput,
  ExtractionQuality,
  ValidateExtractionInput,
  ParsedArtifactInput,
} from "@src/types/extraction.types";
import { throwError } from "@utils/throw-error";

const { EXTRACTION_INTEGRITY } = EXTRACTION_ERRORS;
const digest = (bytes: Buffer | string) =>
  createHash("sha256").update(bytes).digest("hex");

export const readExtractionArtifact = async ({
  storage,
  part,
  maxBytes,
}: ParsedArtifactInput) => {
  const body = await storage.readObject({
    key: part.key,
    maxBytes: Math.min(maxBytes, part.bytes),
  });
  if (body.length !== part.bytes || digest(body) !== part.sha256) {
    const { code, message } = EXTRACTION_INTEGRITY;
    throwError(503, code, message);
  }
  return body;
};
const layoutTypes: Record<string, PolicyElementType> = {
  LAYOUT_TITLE: PolicyElementType.TITLE,
  LAYOUT_SECTION_HEADER: PolicyElementType.SECTION_HEADER,
  LAYOUT_TEXT: PolicyElementType.TEXT,
  LAYOUT_LIST: PolicyElementType.LIST,
  LAYOUT_TABLE: PolicyElementType.TABLE,
  LAYOUT_HEADER: PolicyElementType.HEADER,
  LAYOUT_FOOTER: PolicyElementType.FOOTER,
  LAYOUT_PAGE_NUMBER: PolicyElementType.PAGE_NUMBER,
  LAYOUT_FIGURE: PolicyElementType.FIGURE,
  LAYOUT_KEY_VALUE: PolicyElementType.TEXT,
};
export const normalizePolicyText = (text: string) =>
  text
    .normalize("NFC")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[\t ]+/g, " ").trim())
    .join("\n")
    .trim();
const geometry = ({ block }: BlockGeometryInput) => ({
  boundingBox: block.Geometry?.BoundingBox
    ? {
        left: block.Geometry.BoundingBox.Left ?? 0,
        top: block.Geometry.BoundingBox.Top ?? 0,
        width: block.Geometry.BoundingBox.Width ?? 0,
        height: block.Geometry.BoundingBox.Height ?? 0,
      }
    : null,
  polygon: (block.Geometry?.Polygon ?? []).map((point) => ({
    x: point.X ?? 0,
    y: point.Y ?? 0,
  })),
});
const related = ({ block, type = "CHILD" }: BlockRelationsInput) =>
  block.Relationships?.filter((item) => item.Type === type).flatMap(
    (item) => item.Ids ?? [],
  ) ?? [];
export const normalizeTextract = ({
  documentId,
  sourceSha256,
  pipelineVersion,
  responses,
}: NormalizeTextractInput): NormalizeTextractResult => {
  const warnings: ExtractionWarning[] = [];
  const warn = (warning: ExtractionWarning) => {
    if (warnings.length < MAX_WARNINGS) warnings.push(warning);
  };
  const blocks = new Map<string, Block>();
  const ordered: Block[] = [];
  for (const block of responses.flatMap((response) => response.Blocks ?? [])) {
    if (!block.Id) {
      warn({
        code: ExtractionWarningCode.MISSING_PROVENANCE,
        pageNumber: block.Page ?? null,
        elementId: null,
      });
      continue;
    }
    const previous = blocks.get(block.Id);
    if (previous) {
      if (JSON.stringify(previous) !== JSON.stringify(block))
        warn({
          code: ExtractionWarningCode.DUPLICATE_BLOCK,
          pageNumber: block.Page ?? null,
          elementId: block.Id,
        });
      continue;
    }
    blocks.set(block.Id, block);
    ordered.push(block);
  }
  const descendants = (block: Block) => {
    const found: Block[] = [];
    const seen = new Set<string>();
    const visit = (current: Block) => {
      if (!current.Id || seen.has(current.Id)) {
        warn({
          code: ExtractionWarningCode.BROKEN_RELATIONSHIP,
          pageNumber: block.Page ?? null,
          elementId: block.Id ?? null,
        });
        return;
      }
      seen.add(current.Id);
      found.push(current);
      for (const id of related({ block: current })) {
        const child = blocks.get(id);
        if (!child) {
          warn({
            code: ExtractionWarningCode.BROKEN_RELATIONSHIP,
            pageNumber: block.Page ?? null,
            elementId: block.Id ?? null,
          });
          continue;
        }
        visit(child);
      }
    };
    visit(block);
    return found;
  };
  const textFor = (block: Block): string => {
    if (block.Text !== undefined) return normalizePolicyText(block.Text);
    const children = related({ block })
      .map((id) => blocks.get(id))
      .filter((item): item is Block => Boolean(item));
    const words = descendants(block).filter(
      (item) => item.BlockType === "WORD",
    );
    const lines = children.filter((item) => item.BlockType === "LINE");
    if (lines.length)
      return normalizePolicyText(
        lines.map((item) => item.Text ?? "").join("\n"),
      );
    if (children.some((item) => item.BlockType?.startsWith("LAYOUT_")))
      return normalizePolicyText(
        children
          .map((item) =>
            descendants(item)
              .filter((child) => child.BlockType === "LINE")
              .map((line) => line.Text ?? "")
              .join("\n"),
          )
          .join("\n"),
      );
    return normalizePolicyText(words.map((item) => item.Text ?? "").join(" "));
  };
  const tableFor = (block: Block): PolicyTable => {
    const cellIds = [
      ...related({ block }),
      ...related({ block, type: "MERGED_CELL" }),
    ];
    const cells = cellIds
      .map((id) => blocks.get(id))
      .filter(
        (item): item is Block =>
          Boolean(item) &&
          (item?.BlockType === "CELL" || item?.BlockType === "MERGED_CELL"),
      );
    const mergedChildren = new Set(
      cells
        .filter((item) => item.BlockType === "MERGED_CELL")
        .flatMap((item) => related({ block: item })),
    );
    const normalized = cells
      .filter((item) => !mergedChildren.has(item.Id ?? ""))
      .map((cell) => ({
        blockId: cell.Id ?? "",
        row: (cell.RowIndex ?? 0) - 1,
        column: (cell.ColumnIndex ?? 0) - 1,
        rowSpan: cell.RowSpan ?? 1,
        columnSpan: cell.ColumnSpan ?? 1,
        text: textFor(cell),
        confidence: cell.Confidence ?? null,
        geometry: geometry({ block: cell }),
        columnHeader: cell.EntityTypes?.includes("COLUMN_HEADER") ?? false,
        merged: cell.BlockType === "MERGED_CELL",
        childBlockIds: descendants(cell).map((item) => item.Id ?? ""),
      }));
    return {
      rows: Math.max(0, ...normalized.map((cell) => cell.row + cell.rowSpan)),
      columns: Math.max(
        0,
        ...normalized.map((cell) => cell.column + cell.columnSpan),
      ),
      cells: normalized,
    };
  };
  const nestedLayouts = new Set(
    ordered
      .filter((block) => block.BlockType === "LAYOUT_LIST")
      .flatMap((block) =>
        descendants(block)
          .slice(1)
          .filter((child) => child.BlockType?.startsWith("LAYOUT_"))
          .map((child) => child.Id),
      ),
  );
  const covered = new Set<string>();
  const elements: PolicyElement[] = [];
  let sectionPath: string[] = [];
  const emit = (block: Block, type: PolicyElementType) => {
    const children = descendants(block);
    children.forEach((child) => {
      if (child.Id) covered.add(child.Id);
    });
    const sourceTable =
      block.BlockType === "TABLE"
        ? block
        : children.find((child) => child.BlockType === "TABLE");
    const table =
      type === PolicyElementType.TABLE && sourceTable
        ? tableFor(sourceTable)
        : null;
    if (type === PolicyElementType.TABLE && !table)
      warn({
        code: ExtractionWarningCode.INVALID_TABLE,
        pageNumber: block.Page ?? null,
        elementId: block.Id ?? null,
      });
    const text = table
      ? table.cells.map((cell) => cell.text).join("\n")
      : textFor(block);
    if (type === PolicyElementType.TITLE) sectionPath = [text];
    if (type === PolicyElementType.SECTION_HEADER)
      sectionPath = [...sectionPath.slice(0, 1), text];
    elements.push({
      id: block.Id ?? "",
      type,
      text,
      confidence: block.Confidence ?? null,
      pageNumber: block.Page ?? 0,
      readingOrder: elements.length,
      sourceBlockType: block.BlockType ?? "UNKNOWN",
      sourceBlockIds: [
        ...new Set([
          ...children.map((child) => child.Id ?? ""),
          ...(sourceTable
            ? descendants(sourceTable).map((child) => child.Id ?? "")
            : []),
        ]),
      ],
      geometry: geometry({ block }),
      sectionPath: [...sectionPath],
      table,
      repeatedFurniture: false,
    });
  };
  for (const block of ordered) {
    const type = layoutTypes[block.BlockType ?? ""];
    if (type && !nestedLayouts.has(block.Id)) emit(block, type);
  }
  for (const block of ordered) {
    if (
      !covered.has(block.Id ?? "") &&
      (block.BlockType === "TABLE" || block.BlockType === "LINE")
    ) {
      warn({
        code: ExtractionWarningCode.MISSING_LAYOUT,
        pageNumber: block.Page ?? null,
        elementId: block.Id ?? null,
      });
      emit(
        block,
        block.BlockType === "TABLE"
          ? PolicyElementType.TABLE
          : PolicyElementType.TEXT,
      );
    }
  }
  for (const block of ordered) {
    if (block.BlockType === "WORD" && !covered.has(block.Id ?? "")) {
      warn({
        code: ExtractionWarningCode.MISSING_LAYOUT,
        pageNumber: block.Page ?? null,
        elementId: block.Id ?? null,
      });
      emit(block, PolicyElementType.TEXT);
    }
  }
  const pageCount = Math.max(
    responses.reduce(
      (maximum, response) =>
        Math.max(maximum, response.DocumentMetadata?.Pages ?? 0),
      0,
    ),
    ordered.reduce((maximum, block) => Math.max(maximum, block.Page ?? 0), 0),
  );
  const furniture = new Map<string, number>();
  for (const element of elements)
    if (
      [PolicyElementType.HEADER, PolicyElementType.FOOTER].includes(
        element.type,
      )
    )
      furniture.set(element.text, (furniture.get(element.text) ?? 0) + 1);
  for (const element of elements)
    element.repeatedFurniture =
      [PolicyElementType.HEADER, PolicyElementType.FOOTER].includes(
        element.type,
      ) && (furniture.get(element.text) ?? 0) > 1;
  const pages = Array.from({ length: pageCount }, (_, index) => ({
    pageNumber: index + 1,
    elements: elements.filter((element) => element.pageNumber === index + 1),
  }));
  if (elements.some((element) => element.pageNumber < 1))
    warn({
      code: ExtractionWarningCode.MISSING_PROVENANCE,
      pageNumber: null,
      elementId: null,
    });
  return {
    document: {
      schemaVersion: 1,
      documentId,
      sourceSha256,
      pipelineVersion,
      parser: ParserName.AWS_TEXTRACT,
      parserVersion:
        responses.find((response) => response.AnalyzeDocumentModelVersion)
          ?.AnalyzeDocumentModelVersion ?? "unknown",
      pages,
    },
    warnings,
  };
};

const criticalContent =
  /\d|[%₹$€£<>=≤≥]|\b(?:not|shall|must|may|except|unless|eligible|eligibility|minimum|maximum)\b/i;
const criticalTokens = (text: string) =>
  text.match(
    /\d[\d.,/–—%-]*|[%₹$€£<>=≤≥]+|\b(?:not|shall|must|may|except|unless)\b/gi,
  ) ?? [];
export const validateExtraction = ({
  document,
  warnings: initialWarnings,
  responses,
  config,
  durationMs,
}: ValidateExtractionInput): ExtractionQuality => {
  const warnings: ExtractionWarning[] = [...initialWarnings];
  const seenWarnings = new Set(
    warnings.map((warning) => JSON.stringify(warning)),
  );
  const warn = (warning: ExtractionWarning) => {
    const key = JSON.stringify(warning);
    if (warnings.length < MAX_WARNINGS && !seenWarnings.has(key)) {
      warnings.push(warning);
      seenWarnings.add(key);
    }
  };
  const blocks = new Map(
    responses
      .flatMap((response) => response.Blocks ?? [])
      .filter((block) => block.Id)
      .map((block) => [block.Id, block]),
  );
  const all = document.pages.flatMap((page) => page.elements);
  if (!all.some((element) => element.text.trim()))
    warn({
      code: ExtractionWarningCode.EMPTY_DOCUMENT,
      pageNumber: null,
      elementId: null,
    });
  if (
    responses.some(
      (response) =>
        response.JobStatus !== "SUCCEEDED" ||
        (response.Warnings?.length ?? 0) > 0,
    )
  )
    warn({
      code: ExtractionWarningCode.PARTIAL_EXTRACTION,
      pageNumber: null,
      elementId: null,
    });
  const pageTexts = new Set<string>();
  let previousOrder = -1;
  for (const page of document.pages) {
    const pageText = page.elements
      .filter(
        (element) =>
          !element.repeatedFurniture &&
          element.type !== PolicyElementType.PAGE_NUMBER,
      )
      .map((element) => element.text)
      .join("\n");
    if (!pageText.trim())
      warn({
        code: ExtractionWarningCode.EMPTY_PAGE,
        pageNumber: page.pageNumber,
        elementId: null,
      });
    else if (pageText.length < 30)
      warn({
        code: ExtractionWarningCode.SPARSE_CONTENT,
        pageNumber: page.pageNumber,
        elementId: null,
      });
    if (pageText.length > 50 && pageTexts.has(pageText))
      warn({
        code: ExtractionWarningCode.DUPLICATED_PAGE,
        pageNumber: page.pageNumber,
        elementId: null,
      });
    pageTexts.add(pageText);
    const contentCounts = new Map<string, number>();
    for (const element of page.elements) {
      const location = { pageNumber: page.pageNumber, elementId: element.id };
      if (element.readingOrder <= previousOrder)
        warn({
          code: ExtractionWarningCode.INVALID_READING_ORDER,
          ...location,
        });
      previousOrder = element.readingOrder;
      if (
        !element.id ||
        element.pageNumber !== page.pageNumber ||
        !element.sourceBlockIds.length ||
        element.sourceBlockIds.some((id) => !blocks.has(id))
      )
        warn({ code: ExtractionWarningCode.MISSING_PROVENANCE, ...location });
      const box = element.geometry.boundingBox;
      if (
        !box ||
        box.left < 0 ||
        box.top < 0 ||
        box.width <= 0 ||
        box.height <= 0 ||
        box.left + box.width > 1.01 ||
        box.top + box.height > 1.01
      )
        warn({ code: ExtractionWarningCode.MISSING_PROVENANCE, ...location });
      if (
        element.text.includes("�") ||
        [...element.text].some((character) => character.charCodeAt(0) < 9)
      )
        warn({ code: ExtractionWarningCode.UNREADABLE_TEXT, ...location });
      if (/\d[?]|[?]\d|[?]%|[<>=≤≥]\s*\S*[?]/.test(element.text))
        warn({ code: ExtractionWarningCode.UNCERTAIN_THRESHOLD, ...location });
      const source = element.sourceBlockIds.map((id) => blocks.get(id));
      const words = source.filter((block) => block?.BlockType === "WORD");
      const confidenceSources = words.length
        ? words
        : source.filter((block) => block?.Text);
      for (const block of confidenceSources) {
        if (!block) continue;
        const threshold = criticalContent.test(block.Text ?? "")
          ? config.textractMinCriticalValueConfidence
          : element.table
            ? config.textractMinTableConfidence
            : config.textractMinTextConfidence;
        if (block.Confidence === undefined)
          warn({
            code: ExtractionWarningCode.CONFIDENCE_UNAVAILABLE,
            ...location,
          });
        else if (block.Confidence < threshold)
          warn({ code: ExtractionWarningCode.LOW_CONFIDENCE, ...location });
      }
      if (element.text && confidenceSources.length === 0)
        warn({
          code: ExtractionWarningCode.CONFIDENCE_UNAVAILABLE,
          ...location,
        });
      const sourceLines = source
        .filter((block) => block?.BlockType === "LINE")
        .map((block) => block?.Text ?? "");
      if (
        !element.table &&
        sourceLines.length &&
        JSON.stringify(
          criticalTokens(normalizePolicyText(sourceLines.join("\n"))),
        ) !== JSON.stringify(criticalTokens(element.text))
      )
        warn({
          code: ExtractionWarningCode.CRITICAL_CONTENT_CHANGED,
          ...location,
        });
      if (!element.repeatedFurniture && element.text.length > 50) {
        const count = (contentCounts.get(element.text) ?? 0) + 1;
        contentCounts.set(element.text, count);
        if (count > 2)
          warn({ code: ExtractionWarningCode.REPEATED_CONTENT, ...location });
      }
      const table = element.table;
      if (table) {
        const occupied = new Set<string>();
        let invalid = !table.rows || !table.columns || !table.cells.length;
        for (const cell of table.cells) {
          if (
            cell.row < 0 ||
            cell.column < 0 ||
            cell.rowSpan < 1 ||
            cell.columnSpan < 1 ||
            cell.row + cell.rowSpan > table.rows ||
            cell.column + cell.columnSpan > table.columns ||
            cell.rowSpan * cell.columnSpan > 10000
          ) {
            invalid = true;
            continue;
          }
          if (cell.confidence === null)
            warn({
              code: ExtractionWarningCode.CONFIDENCE_UNAVAILABLE,
              ...location,
            });
          else if (cell.confidence < config.textractMinTableConfidence)
            warn({ code: ExtractionWarningCode.LOW_CONFIDENCE, ...location });
          for (let row = cell.row; row < cell.row + cell.rowSpan; row++)
            for (
              let column = cell.column;
              column < cell.column + cell.columnSpan;
              column++
            ) {
              const key = `${row}:${column}`;
              if (occupied.has(key)) invalid = true;
              occupied.add(key);
            }
        }
        if (invalid)
          warn({ code: ExtractionWarningCode.INVALID_TABLE, ...location });
      }
    }
  }
  return {
    status: warnings.length
      ? ProcessingStatus.REVIEW_REQUIRED
      : ProcessingStatus.PARSED,
    warnings,
    metrics: {
      pageCount: document.pages.length,
      elementCount: all.length,
      tableCount: all.filter((element) => element.table).length,
      warningCount: warnings.length,
      durationMs,
    },
  };
};
