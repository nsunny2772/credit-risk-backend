import type {
  ExtractedField,
  ExtractedStatement,
  RawOcr,
} from "@src/validations/legacy/statement-extraction.schema";
import { rawOcrSchema } from "@src/validations/legacy/statement-extraction.schema";
import { AppError } from "@utils/app-error";

const months = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
];
const date = (text: string) => {
  const parts = /^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/.exec(text.trim());
  if (!parts) return null;
  const month = months.indexOf(parts[2]!.slice(0, 3).toLowerCase());
  if (month < 0) return null;
  const value = `${parts[3]}-${String(month + 1).padStart(2, "0")}-${parts[1]!.padStart(2, "0")}`;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
    ? value
    : null;
};

const money = (text: string) => {
  const clean = text.trim();
  if (
    !/^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3})\.\d{2}$/.test(clean)
  )
    return null;
  return BigInt(clean.replaceAll(",", "").replace(".", "")).toString();
};

export const parseStatement = (input: RawOcr): ExtractedStatement => {
  const raw = rawOcrSchema.parse(input);
  const regions = raw.regions;
  if (
    !regions.some((row) => /^SYNTHETIC BANK STATEMENT$/i.test(row.text.trim()))
  )
    throw new AppError(
      422,
      "UNSUPPORTED_STATEMENT",
      "The synthetic statement heading could not be read",
    );
  const field = (value: string | null, regionIds: number[]): ExtractedField => {
    const confidence = regionIds.length
      ? Math.min(...regionIds.map((id) => regions[id]!.confidence))
      : null;
    return {
      value,
      regionIds,
      confidence,
      uncertain: value === null || confidence === null || confidence < 0.9,
    };
  };
  const matched = (
    pattern: RegExp,
    transform: (match: RegExpExecArray) => string | null = (match) =>
      match[1] ?? null,
  ) => {
    const id = regions.findIndex((row) => pattern.test(row.text));
    return id < 0
      ? field(null, [])
      : field(transform(pattern.exec(regions[id]!.text)!), [id]);
  };
  const borrowerId = matched(/Borrower:\s*(B-\d+)/i);
  const accountId = matched(/Account:\s*(A-\d+)/i);
  const currency = matched(/Currency:\s*(INR)\b/i, () => "INR");
  const period = matched(
    /Period:\s*(\d{1,2}\s+[A-Za-z]+\s+\d{4})\s+to\s+(\d{1,2}\s+[A-Za-z]+\s+\d{4})/i,
    (match) => {
      const start = date(match[1]!);
      const end = date(match[2]!);
      if (
        !start ||
        !end ||
        !start.endsWith("-01") ||
        start.slice(0, 7) !== end.slice(0, 7)
      )
        return null;
      const lastDay = new Date(`${start}T00:00:00Z`);
      lastDay.setUTCMonth(lastDay.getUTCMonth() + 1);
      lastDay.setUTCDate(0);
      return lastDay.toISOString().slice(0, 10) === end ? start : null;
    },
  );
  const openingPaise = matched(
    /Opening balance:\s*(?:INR\s*)?([\d,.]+)/i,
    (match) => money(match[1]!),
  );
  const closingPaise = matched(
    /Closing balance:\s*(?:INR\s*)?([\d,.]+)/i,
    (match) => money(match[1]!),
  );
  const credit = regions.find((row) => /^Credit INR$/i.test(row.text.trim()));
  const debit = regions.find((row) => /^Debit INR$/i.test(row.text.trim()));
  const dates = regions.flatMap((row, id) => (date(row.text) ? [id] : []));
  const transactions = dates.slice(0, 50).map((id, row) => {
    const cell = regions[id]!;
    const y = (cell.box[1] + cell.box[3]) / 2;
    const neighbours = regions.flatMap((region, index) =>
      Math.abs((region.box[1] + region.box[3]) / 2 - y) <=
        Math.max(cell.box[3] - cell.box[1], region.box[3] - region.box[1]) *
          0.75 && region.text.trim()
        ? [index]
        : [],
    );
    const amountIds = neighbours.filter(
      (index) => money(regions[index]!.text) !== null,
    );
    const descriptionIds = neighbours.filter(
      (index) =>
        index !== id &&
        !amountIds.includes(index) &&
        regions[index]!.box[0] > cell.box[2] &&
        (!credit || regions[index]!.box[2] < credit.box[0]),
    );
    let amount: string | null = null;
    if (credit && debit && amountIds.length === 1) {
      const amountCell = regions[amountIds[0]!]!;
      const x = (amountCell.box[0] + amountCell.box[2]) / 2;
      const creditDistance = Math.abs(x - (credit.box[0] + credit.box[2]) / 2);
      const debitDistance = Math.abs(x - (debit.box[0] + debit.box[2]) / 2);
      if (
        Math.min(creditDistance, debitDistance) < 120 &&
        Math.abs(creditDistance - debitDistance) > 80
      )
        amount =
          (debitDistance < creditDistance ? "-" : "") + money(amountCell.text);
    }
    return {
      row: row + 1,
      page: 1 as const,
      bookedOn: field(date(cell.text), [id]),
      description: field(
        descriptionIds.length
          ? descriptionIds.map((index) => regions[index]!.text).join(" ")
          : null,
        descriptionIds,
      ),
      amountPaise: field(amount, [
        ...amountIds,
        ...(credit && debit
          ? [regions.indexOf(credit), regions.indexOf(debit)]
          : []),
      ]),
    };
  });
  const warnings: string[] = [];
  if (!credit || !debit)
    warnings.push(
      "Credit or debit column could not be read; verify amounts against the original.",
    );
  if (!transactions.length || dates.length > 50)
    warnings.push(
      "Transaction rows are missing or exceed this supported statement format.",
    );
  if (
    [
      borrowerId,
      accountId,
      period,
      currency,
      openingPaise,
      closingPaise,
      ...transactions.flatMap((row) => [
        row.bookedOn,
        row.description,
        row.amountPaise,
      ]),
    ].some((item) => item.uncertain)
  )
    warnings.push(
      "Missing or low-confidence fields require correction against the original page.",
    );
  if (
    openingPaise.value !== null &&
    closingPaise.value !== null &&
    transactions.length &&
    transactions.every((row) => row.amountPaise.value !== null)
  ) {
    const calculated = transactions.reduce(
      (sum, row) => sum + BigInt(row.amountPaise.value!),
      BigInt(openingPaise.value),
    );
    if (calculated !== BigInt(closingPaise.value))
      warnings.push(
        "Opening balance and transaction totals do not reconcile with the closing balance.",
      );
  }
  warnings.push(
    "Analyst verification is required; statement transfers are not posted loan repayments.",
  );
  return {
    ...raw,
    borrowerId,
    accountId,
    period,
    currency,
    openingPaise,
    closingPaise,
    transactions,
    warnings,
  };
};
