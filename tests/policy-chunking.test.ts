import assert from "node:assert/strict";

import { ChunkType } from "@constants/chunking.constants";
import { PolicyElementType } from "@constants/extraction.constants";
import createPolicyChunker, {
  validatePolicyChunks,
} from "@services/documentService/policyChunking.service";
import { createTokenCounter } from "@utils/token-counter";
import {
  sampleDocument,
  sampleElement,
  sampleTable,
} from "@tests/policy-chunking.samples";

const tokens = createTokenCounter();
const settings = { target: 100, maximum: 160, overlap: 15 };
const chunker = createPolicyChunker({ tokens, settings });
describe("Textract-aware policy chunking", function () {
  this.timeout(20000);
  it("keeps numbered sections separate and groups related paragraphs", async () => {
    const document = sampleDocument([
      sampleElement("7. Eligibility", {
        type: PolicyElementType.SECTION_HEADER,
      }),
      sampleElement("7.1 Credit Score", {
        type: PolicyElementType.SECTION_HEADER,
      }),
      sampleElement("Applicant score must be >= 750."),
      sampleElement("This rule applies to all applicants."),
      sampleElement("7.2 Debt-to-Income Ratio", {
        type: PolicyElementType.SECTION_HEADER,
      }),
      sampleElement("DTI shall not exceed 40%."),
    ]);
    const chunks = await chunker.chunk(document);
    assert.equal(chunks.length, 2);
    assert.equal(chunks[0]?.clauseReference, "7.1");
    assert.deepEqual(chunks[0]?.sectionPath, [
      "7. Eligibility",
      "7.1 Credit Score",
    ]);
    assert.equal(chunks[0]?.sourceElementIds.length, 2);
    assert.ok(chunks[1]?.text.includes("40%"));
  });
  it("supports heading-and-bullets and preserves external list introductions", async () => {
    const document = sampleDocument([
      sampleElement("BORROWER REQUIREMENTS", {
        type: PolicyElementType.SECTION_HEADER,
      }),
      sampleElement("Applicants must satisfy:"),
      sampleElement("• Credit score >= 750\n• DTI <= 40%", {
        type: PolicyElementType.LIST,
      }),
    ]);
    const chunks = await chunker.chunk(document);
    assert.equal(chunks.length, 1);
    assert.equal(chunks[0]?.type, ChunkType.LIST);
    assert.ok(chunks[0]?.text.startsWith("Applicants must satisfy:"));
    assert.deepEqual(chunks[0]?.sectionPath, ["BORROWER REQUIREMENTS"]);
  });
  it("splits long sections deterministically without splitting protected expressions", async () => {
    const sentence =
      "Applicants SHALL NOT exceed <= 40% and MUST NOT ignore >= 750, ₹25,00,000, 8.5%, 24 months or Clause 7.2.1 EXCEPT UNLESS stated.";
    const document = sampleDocument([
      sampleElement("Detailed Requirements", {
        type: PolicyElementType.SECTION_HEADER,
      }),
      sampleElement(Array.from({ length: 12 }, () => sentence).join("\n\n")),
    ]);
    const first = await chunker.chunk(document);
    assert.ok(first.length > 1);
    assert.deepEqual(await chunker.chunk(document), first);
    for (const expression of [
      "SHALL NOT",
      "MUST NOT",
      "<= 40%",
      ">= 750",
      "₹25,00,000",
      "8.5%",
      "24 months",
      "Clause 7.2.1",
      "EXCEPT",
      "UNLESS",
    ])
      assert.ok(
        first.some((chunk) => chunk.text.includes(expression)),
        expression,
      );
    assert.ok(
      first.every(
        (chunk) =>
          chunk.tokenCount <= settings.maximum &&
          chunk.heading === "Detailed Requirements",
      ),
    );
  });
  it("keeps list context on every split including an internal introduction", async () => {
    const document = sampleDocument([
      sampleElement("Requirements", { type: PolicyElementType.SECTION_HEADER }),
      sampleElement(
        "Applicants must satisfy:\n" +
          Array.from(
            { length: 30 },
            (_, index) => `${index + 1}. Credit score >= 750 and DTI <= 40%.`,
          ).join("\n"),
        { type: PolicyElementType.LIST },
      ),
    ]);
    const chunks = await chunker.chunk(document);
    assert.ok(chunks.length > 1);
    assert.ok(
      chunks.every((chunk) =>
        chunk.text.startsWith("Applicants must satisfy:"),
      ),
    );
  });
  it("does not force boundaries at page changes", async () => {
    const document = sampleDocument([
      sampleElement("Financial Eligibility", {
        type: PolicyElementType.SECTION_HEADER,
      }),
      sampleElement("Applicant DTI shall not", { pageNumber: 1 }),
      sampleElement("exceed 40%.", { pageNumber: 2 }),
    ]);
    const chunks = await chunker.chunk(document);
    assert.equal(chunks.length, 1);
    assert.equal(chunks[0]?.pageStart, 1);
    assert.equal(chunks[0]?.pageEnd, 2);
    assert.equal(chunks[0]?.metadata.sourceGeometry.length, 2);
  });
  it("retains table headers, complete rows, table identity and source geometry", async () => {
    const table = sampleTable(20);
    const element = sampleElement(
      table.cells.map((cell) => cell.text).join("\n"),
      { type: PolicyElementType.TABLE, table },
    );
    const document = sampleDocument([
      sampleElement("Risk Grades", { type: PolicyElementType.SECTION_HEADER }),
      element,
    ]);
    const chunks = await chunker.chunk(document);
    assert.ok(chunks.length > 1);
    assert.ok(
      chunks.every(
        (chunk) =>
          chunk.type === ChunkType.TABLE &&
          chunk.text.includes("Grade") &&
          chunk.text.includes("Maximum DTI") &&
          chunk.metadata.tableId === element.id,
      ),
    );
    assert.ok(
      chunks.some(
        (chunk) => chunk.text.includes("750") && chunk.text.includes("40%"),
      ),
    );
    const cells = new Set(
      chunks.flatMap((chunk) => chunk.metadata.cellIds ?? []),
    );
    assert.equal(cells.size, 57);
  });
  it("keeps row-spanning merged cells in the same table chunk", async () => {
    const table = sampleTable(3);
    table.cells = table.cells.filter(
      (cell) => !(cell.row === 2 && cell.column === 0),
    );
    const merged = table.cells.find(
      (cell) => cell.row === 1 && cell.column === 0,
    )!;
    merged.merged = true;
    merged.rowSpan = 2;
    const chunks = await chunker.chunk(
      sampleDocument([
        sampleElement(table.cells.map((cell) => cell.text).join("\n"), {
          type: PolicyElementType.TABLE,
          table,
        }),
      ]),
    );
    assert.equal(chunks.length, 1);
    assert.equal(chunks[0]?.metadata.rowEnd, 2);
  });
  it("rejects a row too large to preserve within the hard maximum", async () => {
    const table = sampleTable(2);
    table.cells[3]!.text = "critical ".repeat(500);
    await assert.rejects(
      chunker.chunk(
        sampleDocument([
          sampleElement("Large table", {
            type: PolicyElementType.TABLE,
            table,
          }),
        ]),
      ),
      /structural/,
    );
  });
  it("skips repeated furniture but preserves legitimate repeated clauses", async () => {
    const document = sampleDocument([
      sampleElement("Bank Policy", {
        type: PolicyElementType.HEADER,
        repeatedFurniture: true,
      }),
      sampleElement("A", { type: PolicyElementType.SECTION_HEADER }),
      sampleElement("Credit score >= 750."),
      sampleElement("B", { type: PolicyElementType.SECTION_HEADER }),
      sampleElement("Credit score >= 750."),
    ]);
    const chunks = await chunker.chunk(document);
    assert.equal(chunks.length, 2);
    assert.ok(chunks.every((chunk) => !chunk.text.includes("Bank Policy")));
  });
  it("deduplicates only provably duplicated source elements while retaining references", async () => {
    const document = sampleDocument([
      sampleElement("DTI <= 40%."),
      sampleElement("DTI <= 40%."),
    ]);
    const chunks = await chunker.chunk(document);
    assert.equal(chunks.length, 1);
    assert.equal(chunks[0]?.sourceElementIds.length, 2);
  });
  it("rejects loss of text, missing provenance and empty input", async () => {
    const document = sampleDocument([
      sampleElement("Applicants MUST NOT exceed 40%."),
    ]);
    const chunks = await chunker.chunk(document);
    assert.throws(
      () =>
        validatePolicyChunks({
          document,
          chunks: [{ ...chunks[0]!, text: "Applicants exceed 40%." }],
          tokens,
          settings,
        }),
      /structural/,
    );
    assert.throws(
      () =>
        validatePolicyChunks({
          document,
          chunks: [{ ...chunks[0]!, sourceElementIds: [] }],
          tokens,
          settings,
        }),
      /structural/,
    );
    await assert.rejects(
      chunker.chunk({ ...document, pages: [] }),
      /structural/,
    );
  });
  it("versions limits and tokenizer assumptions", () => {
    assert.notEqual(
      createPolicyChunker({ tokens, settings: { ...settings, target: 101 } })
        .version,
      chunker.version,
    );
    assert.notEqual(
      createPolicyChunker({
        tokens: { ...tokens, version: "other-tokenizer" },
        settings,
      }).version,
      chunker.version,
    );
  });
});
