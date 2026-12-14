import { createHash } from "node:crypto";

import { RecursiveCharacterTextSplitter } from "@langchain/textsplitters";

import {
  CHUNKING_VERSION,
  ChunkType,
  CHUNK_ERRORS,
  MAX_CHUNKS,
} from "@constants/chunking.constants";
import { PolicyElementType } from "@constants/extraction.constants";
import type { NormalizedDocument } from "@src/types/extraction.types";
import type {
  ChunkerDependencies,
  DocumentChunker,
  ChunkUnit,
  ChunkDraft,
  ValidateChunksInput,
} from "@src/types/chunking.types";
import { throwError } from "@utils/throw-error";

const { INVALID } = CHUNK_ERRORS;
const invalid: () => never = () => {
  const { code, message } = INVALID;
  throwError(422, code, message);
};
const criticalPattern =
  /\b(?:SHALL|MUST)\s+NOT\b|\b(?:Clause|Section)\s+\d+(?:\.\d+)*|[<>≤≥]=?\s*[-+]?\d[\d,.]*(?:\s*%)?|[₹$€£]\s*\d[\d,.]*(?:\s*(?:crore|lakh|million|billion))?|\d[\d,.]*(?:\s*%|\s+(?:months?|years?|days?))|\b(?:EXCEPT|UNLESS)\b/gi;
const samePath = (units: ChunkUnit[]) =>
  units.every(
    (unit) => JSON.stringify(unit.path) === JSON.stringify(units[0]?.path),
  );
const contextText = (unit: ChunkUnit) =>
  unit.path.length ? unit.path.join(" > ") + "\n\n" : "";
const createPolicyChunker = ({
  settings,
  tokens,
}: ChunkerDependencies): DocumentChunker => {
  if (
    settings.target > settings.maximum ||
    settings.overlap >= settings.target ||
    settings.maximum < 64
  )
    invalid();
  const version =
    CHUNKING_VERSION +
    "-" +
    createHash("sha256")
      .update(
        JSON.stringify({
          settings,
          tokenizer: tokens.version,
          splitter: "langchain-recursive-v1",
        }),
      )
      .digest("hex")
      .slice(0, 16);
  const split = async (unit: ChunkUnit) => {
    const prefix = contextText(unit);
    const budget =
      settings.maximum - tokens.count(prefix) - (unit.reservedTokens ?? 0) - 8;
    if (budget < 16) invalid();
    if (
      tokens.count(prefix + unit.text) + (unit.reservedTokens ?? 0) <=
      settings.maximum
    )
      return [unit];
    const protectedParts: string[] = [];
    const masked = unit.text.replace(criticalPattern, (match) => {
      const index = protectedParts.push(match) - 1;
      return `\uE000${index}\uE001`;
    });
    const restore = (text: string) =>
      text.replace(
        /\uE000(\d+)\uE001/g,
        (_, index) => protectedParts[Number(index)] ?? invalid(),
      );
    const splitter = new RecursiveCharacterTextSplitter({
      chunkSize: Math.min(settings.target, budget),
      chunkOverlap: Math.min(settings.overlap, Math.floor(budget / 4)),
      lengthFunction: (text) => tokens.count(restore(text)),
      keepSeparator: true,
      separators: ["\n\n", "\n", ". ", "; ", " "],
    });
    const pieces = await splitter.splitText(masked);
    const results: ChunkUnit[] = [];
    let cursor = 0;
    let previousEnd = 0;
    const spans =
      unit.ranges ??
      unit.sources.map((source) => ({
        elementId: source.elementId,
        sourceStart: source.start,
        unitStart: 0,
        unitEnd: unit.text.length,
      }));
    for (const piece of pieces) {
      const text = restore(piece);
      let start = unit.text.indexOf(text, cursor);
      while (
        start >= 0 &&
        start < previousEnd &&
        tokens.count(unit.text.slice(start, previousEnd)) > settings.overlap
      )
        start = unit.text.indexOf(text, start + 1);
      if (
        start < 0 ||
        tokens.count(prefix + text) + (unit.reservedTokens ?? 0) >
          settings.maximum
      )
        invalid();
      const end = start + text.length;
      const sources = spans
        .filter((span) => span.unitStart < end && span.unitEnd > start)
        .map((span) => ({
          elementId: span.elementId,
          start:
            span.sourceStart + Math.max(start, span.unitStart) - span.unitStart,
          end: span.sourceStart + Math.min(end, span.unitEnd) - span.unitStart,
        }));
      const ids = new Set(sources.map((source) => source.elementId));
      results.push({
        ...unit,
        ranges: undefined,
        text,
        sources,
        elements: unit.elements.filter((element) => ids.has(element.id)),
        overlapTokens: tokens.count(
          unit.text.slice(start, Math.max(start, previousEnd)),
        ),
      });
      previousEnd = end;
      cursor = start + 1;
    }
    return results;
  };
  const chunk = async (document: NormalizedDocument) => {
    const units: ChunkUnit[] = [];
    let path: string[] = [];
    const seen = new Map<string, ChunkUnit>();
    const ordered = document.pages
      .flatMap((page) => page.elements)
      .sort((a, b) => a.readingOrder - b.readingOrder);
    for (const element of ordered) {
      if (
        element.repeatedFurniture ||
        [
          PolicyElementType.HEADER,
          PolicyElementType.FOOTER,
          PolicyElementType.PAGE_NUMBER,
        ].includes(element.type) ||
        !element.text.trim()
      )
        continue;
      if (
        [PolicyElementType.TITLE, PolicyElementType.SECTION_HEADER].includes(
          element.type,
        )
      ) {
        const number = element.text.match(/^(\d+(?:\.\d+)*)[.)]?\s/);
        const depth = number ? number[1]!.split(".").length : 1;
        path =
          element.type === PolicyElementType.TITLE
            ? [element.text]
            : number
              ? [
                  ...path.filter((heading) => {
                    const match = heading.match(/^(\d+(?:\.\d+)*)[.)]?\s/);
                    return (
                      !match ||
                      (match[1]!.split(".").length < depth &&
                        number[1]!.startsWith(match[1]! + "."))
                    );
                  }),
                  element.text,
                ]
              : [...element.sectionPath.slice(0, -1), element.text];
        continue;
      }
      const section = path.length ? [...path] : [...element.sectionPath];
      const fingerprint = JSON.stringify([
        element.pageNumber,
        element.type,
        element.text,
        element.geometry,
        element.table,
        section,
        element.geometry.boundingBox ? null : element.id,
      ]);
      const duplicate = seen.get(fingerprint);
      if (duplicate) {
        duplicate.elements.push(element);
        duplicate.sources.push({
          elementId: element.id,
          start: 0,
          end: element.text.length,
        });
        continue;
      }
      const unit: ChunkUnit = {
        type: element.table
          ? ChunkType.TABLE
          : element.type === PolicyElementType.LIST
            ? ChunkType.LIST
            : ChunkType.TEXT,
        text: element.text,
        page: element.pageNumber,
        path: section,
        sources: [
          { elementId: element.id, start: 0, end: element.text.length },
        ],
        elements: [element],
        overlapTokens: 0,
      };
      if (element.table) {
        unit.table = element.table;
        unit.tableId = element.id;
      }
      seen.set(fingerprint, unit);
      units.push(unit);
    }
    const logical: ChunkUnit[] = [];
    for (const unit of units) {
      const previous = logical.at(-1);
      const continuation =
        previous &&
        unit.type === ChunkType.TEXT &&
        previous.type === ChunkType.TEXT &&
        samePath([previous, unit]) &&
        !/[.!?;:]$/.test(previous.text.trimEnd());
      if (continuation) {
        const offset = previous.text.length + 2;
        previous.ranges ??= previous.sources.map((source) => ({
          elementId: source.elementId,
          sourceStart: source.start,
          unitStart: 0,
          unitEnd: previous.text.length,
        }));
        previous.ranges.push(
          ...unit.sources.map((source) => ({
            elementId: source.elementId,
            sourceStart: source.start,
            unitStart: offset,
            unitEnd: offset + unit.text.length,
          })),
        );
        previous.text += "\n\n" + unit.text;
        previous.sources.push(...unit.sources);
        previous.elements.push(...unit.elements);
      } else
        logical.push({
          ...unit,
          sources: [...unit.sources],
          elements: [...unit.elements],
        });
    }
    const expanded: ChunkUnit[] = [];
    for (const unit of logical) {
      if (unit.table) {
        const table = unit.table;
        const explicitHeaders = table.cells.filter((cell) => cell.columnHeader);
        const headers = explicitHeaders.length
          ? explicitHeaders
          : table.cells.filter((cell) => cell.row === 0);
        const headerRows = new Set(
          headers.flatMap((cell) =>
            Array.from({ length: cell.rowSpan }, (_, i) => cell.row + i),
          ),
        );
        const headerText = headers
          .map(
            (cell) =>
              `[${explicitHeaders.length ? "column" : "context row 1, column"} ${cell.column + 1}] ${cell.text}`,
          )
          .join(" | ");
        const groups: ChunkUnit[] = [];
        for (let row = 0; row < table.rows; row++) {
          if (headerRows.has(row)) continue;
          const start = row;
          let end = row;
          for (let check = start; check <= end; check++)
            for (const cell of table.cells)
              if (cell.row <= check && cell.row + cell.rowSpan > check)
                end = Math.max(end, cell.row + cell.rowSpan - 1);
          if (end >= table.rows) invalid();
          const cells = table.cells.filter(
            (cell) =>
              cell.row >= start && cell.row <= end && !cell.columnHeader,
          );
          if (!cells.length) continue;
          const text =
            (headerText ? headerText + "\n" : "") +
            cells
              .map(
                (cell) =>
                  `[row ${cell.row + 1}, column ${cell.column + 1}${cell.rowSpan > 1 ? `, row span ${cell.rowSpan}` : ""}${cell.columnSpan > 1 ? `, column span ${cell.columnSpan}` : ""}] ${cell.text}`,
              )
              .join("\n");
          const group = {
            ...unit,
            text,
            rowStart: start,
            rowEnd: end,
            headerCellIds: headers.map((cell) => cell.blockId),
            cellIds: cells.map((cell) => cell.blockId),
          };
          if (tokens.count(contextText(group) + text) > settings.maximum)
            invalid();
          groups.push(group);
          row = end;
        }
        if (!groups.length) invalid();
        for (const group of groups) {
          const previous = expanded.at(-1);
          const withoutHeader = group.text.slice(
            headerText ? headerText.length + 1 : 0,
          );
          if (
            previous &&
            previous.tableId === group.tableId &&
            tokens.count(
              contextText(previous) + previous.text + "\n" + withoutHeader,
            ) <= settings.target
          ) {
            previous.text += "\n" + withoutHeader;
            previous.rowEnd = group.rowEnd;
            previous.cellIds = [
              ...(previous.cellIds ?? []),
              ...(group.cellIds ?? []),
            ];
          } else expanded.push(group);
        }
      } else if (unit.type === ChunkType.LIST) {
        const previous = expanded.at(-1);
        let introduction =
          previous?.type === ChunkType.TEXT &&
          previous.text.trimEnd().endsWith(":") &&
          samePath([previous, unit])
            ? previous
            : undefined;
        if (introduction) expanded.pop();
        const internalIntro = unit.text.match(/^([^\n]+:)\n+/);
        let body = unit;
        if (!introduction && internalIntro) {
          const end = internalIntro[0].length;
          introduction = {
            ...unit,
            type: ChunkType.TEXT,
            text: internalIntro[1]!,
            sources: unit.sources.map((source) => ({
              ...source,
              end: source.start + internalIntro[1]!.length,
            })),
          };
          body = {
            ...unit,
            text: unit.text.slice(end),
            sources: unit.sources.map((source) => ({
              ...source,
              start: source.start + end,
            })),
          };
        }
        if (introduction)
          body = {
            ...body,
            reservedTokens: tokens.count(introduction.text + "\n") + 8,
          };
        const pieces = await split(body);
        for (const piece of pieces) {
          if (introduction) {
            piece.text = introduction.text + "\n" + piece.text;
            piece.sources = [...introduction.sources, ...piece.sources];
            piece.elements = [...introduction.elements, ...piece.elements];
            if (
              tokens.count(contextText(piece) + piece.text) > settings.maximum
            )
              invalid();
          }
          expanded.push(piece);
        }
      } else expanded.push(...(await split(unit)));
    }
    const grouped: ChunkUnit[] = [];
    for (const unit of expanded) {
      const previous = grouped.at(-1);
      if (
        previous &&
        unit.type === ChunkType.TEXT &&
        previous.type === ChunkType.TEXT &&
        !unit.overlapTokens &&
        !previous.overlapTokens &&
        samePath([previous, unit]) &&
        tokens.count(contextText(unit) + previous.text + "\n\n" + unit.text) <=
          settings.target
      ) {
        previous.text += "\n\n" + unit.text;
        previous.elements.push(...unit.elements);
        previous.sources.push(...unit.sources);
      } else
        grouped.push({
          ...unit,
          elements: [...unit.elements],
          sources: [...unit.sources],
        });
    }
    const chunks: ChunkDraft[] = grouped.map((unit, chunkIndex) => {
      const heading = unit.path.at(-1) ?? null;
      const clauseReference =
        heading?.match(/^(?:Clause\s+|Section\s+)?(\d+(?:\.\d+)*)/i)?.[1] ??
        null;
      const searchText = contextText(unit) + unit.text;
      return {
        chunkIndex,
        type: unit.type,
        text: unit.text,
        searchText,
        tokenCount: tokens.count(searchText),
        pageStart: Math.min(
          ...unit.elements.map((element) => element.pageNumber),
        ),
        pageEnd: Math.max(
          ...unit.elements.map((element) => element.pageNumber),
        ),
        sectionPath: unit.path,
        heading,
        clauseReference,
        sourceElementIds: [
          ...new Set(unit.elements.map((element) => element.id)),
        ],
        sourceBlockIds: [
          ...new Set(
            unit.elements.flatMap((element) => element.sourceBlockIds),
          ),
        ],
        metadata: {
          sources: unit.sources,
          sourceGeometry: unit.elements.map((element) => ({
            elementId: element.id,
            pageNumber: element.pageNumber,
            geometry: element.geometry,
          })),
          tableId: unit.tableId,
          rowStart: unit.rowStart,
          rowEnd: unit.rowEnd,
          headerCellIds: unit.headerCellIds,
          cellIds: unit.cellIds,
          overlapTokens: unit.overlapTokens,
        },
      };
    });
    validatePolicyChunks({ document, chunks, tokens, settings });
    return chunks;
  };
  return { version, chunk };
};
export const validatePolicyChunks = ({
  document,
  chunks,
  tokens,
  settings,
}: ValidateChunksInput) => {
  if (!chunks.length || chunks.length > MAX_CHUNKS) invalid();
  const elements = new Map(
    document.pages
      .flatMap((page) => page.elements)
      .map((element) => [element.id, element]),
  );
  const covered = new Map<string, number[]>();
  for (const [index, chunk] of chunks.entries()) {
    if (
      index !== chunk.chunkIndex ||
      !chunk.text.trim() ||
      !chunk.sourceElementIds.length ||
      !chunk.sourceBlockIds.length ||
      chunk.tokenCount !== tokens.count(chunk.searchText) ||
      chunk.tokenCount > settings.maximum ||
      chunk.pageStart < 1 ||
      chunk.pageEnd < chunk.pageStart
    )
      invalid();
    for (const source of chunk.metadata.sources) {
      const element = elements.get(source.elementId);
      if (
        !element ||
        source.start < 0 ||
        source.end > element.text.length ||
        source.end <= source.start ||
        element.pageNumber < chunk.pageStart ||
        element.pageNumber > chunk.pageEnd
      )
        invalid();
      if (
        chunk.type !== ChunkType.TABLE &&
        !chunk.text.includes(element.text.slice(source.start, source.end))
      )
        invalid();
      const positions = covered.get(source.elementId) ?? [];
      positions.push(source.start, source.end);
      covered.set(source.elementId, positions);
    }
    if (chunk.type === ChunkType.TABLE) {
      const element = elements.get(chunk.metadata.tableId ?? "");
      if (!element?.table) invalid();
      const selected = new Set([
        ...(chunk.metadata.headerCellIds ?? []),
        ...(chunk.metadata.cellIds ?? []),
      ]);
      if (
        !selected.size ||
        element.table.cells.some(
          (cell) =>
            selected.has(cell.blockId) && !chunk.text.includes(cell.text),
        )
      )
        invalid();
    }
  }
  for (const element of elements.values()) {
    if (
      !element.text.trim() ||
      element.repeatedFurniture ||
      [
        PolicyElementType.TITLE,
        PolicyElementType.SECTION_HEADER,
        PolicyElementType.HEADER,
        PolicyElementType.FOOTER,
        PolicyElementType.PAGE_NUMBER,
      ].includes(element.type)
    )
      continue;
    const positions = covered.get(element.id);
    if (!positions) invalid();
    if (element.table) {
      const references = new Set(
        chunks
          .filter(
            (chunk) =>
              chunk.type === ChunkType.TABLE &&
              chunk.sourceElementIds.includes(element.id),
          )
          .flatMap((chunk) => [
            ...(chunk.metadata.headerCellIds ?? []),
            ...(chunk.metadata.cellIds ?? []),
          ]),
      );
      if (element.table.cells.some((cell) => !references.has(cell.blockId)))
        invalid();
      continue;
    }
    const ranges = Array.from({ length: positions.length / 2 }, (_, i) => [
      positions[i * 2]!,
      positions[i * 2 + 1]!,
    ]).sort((a, b) => a[0]! - b[0]!);
    let end = 0;
    for (const range of ranges) {
      if (element.text.slice(end, range[0]).trim()) invalid();
      end = Math.max(end, range[1]!);
    }
    if (element.text.slice(end).trim()) invalid();
  }
};
export default createPolicyChunker;
