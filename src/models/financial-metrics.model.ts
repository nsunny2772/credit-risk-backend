import { z } from "zod";

import { FinancialInputType } from "@constants/financial-metrics.constants";

export const financialInputSchema = z
  .object({
    type: z.enum(FinancialInputType),
    amountPaise: z.string().regex(/^-?(0|[1-9]\d{0,16})$/),
    documentId: z.uuid(),
    extractionId: z.uuid(),
    page: z.number().int().positive(),
    elementId: z.string().min(1).max(200),
    quote: z.string().trim().min(1).max(200),
  })
  .strict();
export const financialCalculationSchema = z
  .object({
    period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
    inputs: z
      .array(financialInputSchema)
      .max(5)
      .refine(
        (inputs) =>
          new Set(inputs.map((input) => input.type)).size === inputs.length,
      ),
    verificationReason: z.string().trim().min(10).max(1000),
  })
  .strict();
