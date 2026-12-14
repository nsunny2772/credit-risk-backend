import { z } from "zod";

import {
  PolicyElementType,
  ParserName,
  ExtractionWarningCode,
} from "@constants/extraction.constants";
import { ProcessingStatus } from "@constants/job.constants";

const finite = z.number().finite();
const confidence = finite.min(0).max(100).nullable();
export const geometrySchema = z
  .object({
    boundingBox: z
      .object({ left: finite, top: finite, width: finite, height: finite })
      .nullable(),
    polygon: z.array(z.object({ x: finite, y: finite })).max(100),
  })
  .strict();
export const tableSchema = z
  .object({
    rows: z.number().int(),
    columns: z.number().int(),
    cells: z
      .array(
        z
          .object({
            blockId: z.string().max(200),
            row: z.number().int(),
            column: z.number().int(),
            rowSpan: z.number().int(),
            columnSpan: z.number().int(),
            text: z.string().max(100000),
            confidence,
            geometry: geometrySchema,
            columnHeader: z.boolean(),
            merged: z.boolean(),
            childBlockIds: z.array(z.string().max(200)).max(10000),
          })
          .strict(),
      )
      .max(50000),
  })
  .strict();
export const elementSchema = z
  .object({
    id: z.string().max(200),
    type: z.enum(PolicyElementType),
    text: z.string().max(500000),
    confidence,
    pageNumber: z.number().int(),
    readingOrder: z.number().int(),
    sourceBlockType: z.string().max(100),
    sourceBlockIds: z.array(z.string().max(200)).max(50000),
    geometry: geometrySchema,
    sectionPath: z.array(z.string().max(500000)).max(100),
    table: tableSchema.nullable(),
    repeatedFurniture: z.boolean(),
  })
  .strict();
export const warningSchema = z
  .object({
    code: z.enum(ExtractionWarningCode),
    pageNumber: z.number().int().nullable(),
    elementId: z.string().max(200).nullable(),
  })
  .strict();
export const normalizedDocumentSchema = z
  .object({
    schemaVersion: z.literal(1),
    documentId: z.string().uuid(),
    sourceSha256: z.string().regex(/^[a-f0-9]{64}$/),
    pipelineVersion: z.string().max(120),
    parser: z.literal(ParserName.AWS_TEXTRACT),
    parserVersion: z.string().max(100),
    pages: z
      .array(
        z
          .object({
            pageNumber: z.number().int(),
            elements: z.array(elementSchema).max(50000),
          })
          .strict(),
      )
      .max(1000),
  })
  .strict();
export const extractionQualitySchema = z
  .object({
    status: z.enum([ProcessingStatus.PARSED, ProcessingStatus.REVIEW_REQUIRED]),
    warnings: z.array(warningSchema).max(2000),
    metrics: z
      .object({
        pageCount: z.number().int(),
        elementCount: z.number().int(),
        tableCount: z.number().int(),
        warningCount: z.number().int(),
        durationMs: finite.nonnegative(),
      })
      .strict(),
  })
  .strict();
export const rawPartSchema = z
  .object({
    key: z.string().max(1000),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    bytes: z.number().int().positive(),
  })
  .strict();
