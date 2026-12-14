import {
  METADATA_FIELDS,
  REQUIRED_METADATA_FIELDS,
  MetadataMethod,
  METADATA_CONFIDENCE_CAPS,
} from "@constants/policy-metadata.constants";
import type {
  MetadataExtractionInput,
  MetadataResult,
  MetadataValues,
  MetadataField,
  MetadataExcerpt,
  MetadataCandidate,
  ResolveMetadataInput,
  MetadataLabelInput,
} from "@src/types/policy-metadata.types";

const labels: Record<MetadataField, string> = {
  title: "(?:policy title|document title)",
  policyReference:
    "(?:policy (?:reference|ref(?:erence)?\\.?|number|no\\.?|code)|document (?:reference|number|code))",
  version: "(?:(?:policy |document )?(?:version|revision)(?: number| no\\.?)?)",
  loanProduct:
    "(?:(?:applicable )?(?:loan |lending )?products?(?: codes?| names?)?|loan types?)",
  effectiveFrom: "(?:effective (?:from|date)|commencement date|valid from)",
  effectiveUntil:
    "(?:effective (?:until|to)|expiry date|valid until|expiration date)",
  supersedesPolicyReference:
    "(?:supersedes policy(?: reference)?|previous policy reference)",
  supersedesVersion: "(?:supersedes version|previous version)",
  approvalDate: "(?:approval date|approved on)",
  issuingDepartment: "(?:issuing department|issued by|policy owner)",
  reviewDate: "(?:(?:next )?review date)",
};
const dateFields = new Set<MetadataField>([
  "effectiveFrom",
  "effectiveUntil",
  "approvalDate",
  "reviewDate",
]);
const months = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];
export const metadataDate = (input: string): string | null => {
  const value = input.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const written = /^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/.exec(value);
  const numeric = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/.exec(value);
  let year: number, month: number, day: number;
  if (iso)
    [year, month, day] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (written) {
    year = Number(written[3]);
    day = Number(written[1]);
    month =
      months.findIndex(
        (name) =>
          name === written[2]!.toLowerCase() ||
          name.slice(0, 3) === written[2]!.toLowerCase(),
      ) + 1;
  } else if (numeric && Number(numeric[1]) > 12) {
    year = Number(numeric[3]);
    month = Number(numeric[2]);
    day = Number(numeric[1]);
  } else return null;
  if (
    year < 1900 ||
    year > 2200 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  )
    return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  )
    return null;
  return date.toISOString().slice(0, 10);
};
export const metadataExcerpts = ({
  document,
  maximumPages,
  maximumCharacters,
}: MetadataExtractionInput): MetadataExcerpt[] => {
  const excerpts: MetadataExcerpt[] = [];
  let remaining = maximumCharacters;
  for (const page of document.pages) {
    if (page.pageNumber > maximumPages) continue;
    for (const element of page.elements) {
      if (
        element.repeatedFurniture ||
        ["HEADER", "FOOTER", "PAGE_NUMBER"].includes(element.type)
      )
        continue;
      const texts = element.table
        ? Array.from({ length: element.table.rows }, (_, index) =>
            element
              .table!.cells.filter((cell) => cell.row === index + 1)
              .sort((a, b) => a.column - b.column)
              .map((cell) => cell.text)
              .join(" | "),
          )
        : [element.text];
      for (const text of texts) {
        if (!text.trim() || text.length > remaining) continue;
        excerpts.push({
          elementId: element.id,
          pageNumber: page.pageNumber,
          text,
          confidence: element.confidence,
          sourceBlockIds: element.sourceBlockIds,
        });
        remaining -= text.length;
      }
    }
  }
  return excerpts;
};
export const emptyMetadata = (): MetadataResult => {
  const result = {} as MetadataResult;
  for (const field of METADATA_FIELDS)
    result[field] = {
      value: null,
      confidence: 0,
      evidence: [],
      candidates: [],
      issues: [],
    };
  return result;
};
export const hasMetadataLabel = ({ field, text }: MetadataLabelInput) =>
  new RegExp(labels[field], "i").test(text);
export const resolveMetadata = ({
  result,
  threshold,
}: ResolveMetadataInput): MetadataResult => {
  for (const field of METADATA_FIELDS) {
    const item = result[field];
    const unique = [
      ...new Set(item.candidates.map((candidate) => candidate.value)),
    ];
    item.issues = [];
    item.evidence = item.candidates.map((candidate) => candidate.evidence);
    item.value = unique.length === 1 ? unique[0]! : null;
    item.confidence =
      unique.length === 1
        ? Math.min(
            ...item.candidates.map(
              (candidate) => candidate.evidence.confidence,
            ),
          )
        : 0;
    if (unique.length > 1) item.issues.push("CONFLICTING_VALUES");
    if (
      !item.value &&
      REQUIRED_METADATA_FIELDS.some((required) => required === field)
    )
      item.issues.push("MISSING_REQUIRED_VALUE");
    if (item.value && item.confidence < threshold)
      item.issues.push("LOW_CONFIDENCE");
    if (item.value && item.value.length > (field === "title" ? 200 : 100))
      item.issues.push("VALUE_TOO_LONG");
    if (item.value && dateFields.has(field) && !metadataDate(item.value))
      item.issues.push("INVALID_OR_AMBIGUOUS_DATE");
  }
  const from = result.effectiveFrom.value,
    until = result.effectiveUntil.value;
  if (
    from &&
    until &&
    metadataDate(from) &&
    metadataDate(until) &&
    metadataDate(until)! < metadataDate(from)!
  )
    result.effectiveUntil.issues.push("INVALID_DATE_RANGE");
  return result;
};
export const metadataValues = (result: MetadataResult): MetadataValues =>
  Object.fromEntries(
    METADATA_FIELDS.map((field) => [field, result[field].value]),
  ) as MetadataValues;
export const extractPolicyMetadata = (
  input: MetadataExtractionInput,
): MetadataResult => {
  const result = emptyMetadata();
  for (const excerpt of metadataExcerpts(input)) {
    for (const field of METADATA_FIELDS) {
      const pattern = new RegExp(
        `(?:^|\\n)\\s*${labels[field]}\\s*[:|]\\s*([^\\n|]+)`,
        "ig",
      );
      for (const match of excerpt.text.matchAll(pattern)) {
        const raw = match[1]!.trim();
        if (!raw) continue;
        const candidate: MetadataCandidate = {
          value: dateFields.has(field) ? (metadataDate(raw) ?? raw) : raw,
          evidence: {
            pageNumber: excerpt.pageNumber,
            elementId: excerpt.elementId,
            sourceBlockIds: excerpt.sourceBlockIds,
            quote: match[0].trim(),
            method: MetadataMethod.DETERMINISTIC,
            confidence: Math.min(
              METADATA_CONFIDENCE_CAPS.LABEL,
              (excerpt.confidence ?? 0) / 100,
            ),
          },
        };
        result[field].candidates.push(candidate);
      }
    }
  }
  if (!result.title.candidates.length) {
    for (const page of input.document.pages.filter(
      (page) => page.pageNumber <= 2,
    )) {
      for (const element of page.elements.filter(
        (element) =>
          element.type === "TITLE" &&
          !element.repeatedFurniture &&
          /policy/i.test(element.text),
      )) {
        result.title.candidates.push({
          value: element.text.trim(),
          evidence: {
            pageNumber: page.pageNumber,
            elementId: element.id,
            sourceBlockIds: element.sourceBlockIds,
            quote: element.text,
            method: MetadataMethod.DETERMINISTIC,
            confidence: Math.min(
              METADATA_CONFIDENCE_CAPS.TITLE,
              (element.confidence ?? 0) / 100,
            ),
          },
        });
      }
    }
  }
  return resolveMetadata({ result, threshold: input.threshold });
};
