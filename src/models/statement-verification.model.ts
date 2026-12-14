import { z } from "zod";

const calendarDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const date = new Date(`${value}T00:00:00Z`);
    return (
      Number.isFinite(date.getTime()) &&
      date.toISOString().slice(0, 10) === value
    );
  });
const validAmount = (value: string) => /^-?(?:0|[1-9]\d{0,14})$/.test(value);
const amount = z.string().refine(validAmount);

export const statementValuesSchema = z
  .object({
    borrowerId: z.string().regex(/^B-\d{4}$/),
    accountId: z.string().min(1).max(80),
    period: calendarDate.refine((value) => value.endsWith("-01")),
    currency: z.literal("INR"),
    openingPaise: amount,
    closingPaise: amount,
    transactions: z
      .array(
        z
          .object({
            bookedOn: calendarDate,
            amountPaise: amount.refine(
              (value) => !validAmount(value) || BigInt(value) !== 0n,
            ),
            description: z.string().trim().min(1).max(200),
            page: z.literal(1),
            row: z.number().int().min(1).max(50),
          })
          .strict(),
      )
      .min(1)
      .max(50),
  })
  .strict();

export const verificationInputSchema = statementValuesSchema
  .extend({ extractionId: z.uuid(), confirmed: z.literal(true) })
  .strict()
  .superRefine((value, ctx) => {
    if (
      !validAmount(value.openingPaise) ||
      !validAmount(value.closingPaise) ||
      value.transactions.some((row) => !validAmount(row.amountPaise))
    )
      return;
    if (
      new Set(value.transactions.map((row) => row.row)).size !==
      value.transactions.length
    )
      ctx.addIssue({
        code: "custom",
        message: "Each source row must be unique",
      });
    if (
      value.transactions.some(
        (row) => row.bookedOn.slice(0, 7) !== value.period.slice(0, 7),
      )
    )
      ctx.addIssue({
        code: "custom",
        message: "Transactions must belong to the statement period",
      });
    if (
      value.transactions.reduce(
        (sum, row) => sum + BigInt(row.amountPaise),
        BigInt(value.openingPaise),
      ) !== BigInt(value.closingPaise)
    )
      ctx.addIssue({ code: "custom", message: "Balances do not reconcile" });
  });

export type StatementValues = z.infer<typeof statementValuesSchema>;
export type VerificationInput = z.infer<typeof verificationInputSchema>;

export interface StatementVerification {
  id: string;
  caseId: string;
  documentId: string;
  extractionId: string;
  statementId: string;
  verifiedAt: string;
  values: StatementValues;
}
