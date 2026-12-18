import { z } from "zod";

export const rawOcrSchema = z
  .object({
    engine: z.literal("paddleocr"),
    version: z.string().min(1).max(40),
    regions: z
      .array(
        z
          .object({
            page: z.literal(1),
            text: z.string().max(1000),
            confidence: z.number().min(0).max(1),
            box: z.tuple([
              z.number().int().min(0),
              z.number().int().min(0),
              z.number().int().min(0),
              z.number().int().min(0),
            ]),
          })
          .strict(),
      )
      .max(500),
  })
  .strict();

export type RawOcr = z.infer<typeof rawOcrSchema>;

export interface ExtractedField {
  value: string | null;
  regionIds: number[];
  confidence: number | null;
  uncertain: boolean;
}

export interface ExtractedStatement {
  engine: string;
  version: string;
  regions: RawOcr["regions"];
  borrowerId: ExtractedField;
  accountId: ExtractedField;
  period: ExtractedField;
  currency: ExtractedField;
  openingPaise: ExtractedField;
  closingPaise: ExtractedField;
  transactions: {
    row: number;
    page: 1;
    bookedOn: ExtractedField;
    description: ExtractedField;
    amountPaise: ExtractedField;
  }[];
  warnings: string[];
}

export interface StatementExtraction {
  id: string;
  caseId: string;
  documentId: string;
  status: "running" | "succeeded" | "failed";
  createdAt: string;
  completedAt: string | null;
  result: ExtractedStatement | null;
  error: { code: string; message: string } | null;
}
