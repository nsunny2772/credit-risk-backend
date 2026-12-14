import assert from "node:assert/strict";

import { documentSchema } from "@models/document.model";
import { extractPolicyMetadata, metadataDate } from "@utils/policy-metadata";
import { MetadataMethod } from "@constants/policy-metadata.constants";
import { sampleDocument, sampleElement } from "@tests/policy-chunking.samples";

const extract = (lines: string[]) =>
  extractPolicyMetadata({
    document: sampleDocument(lines.map((line) => sampleElement(line))),
    threshold: 0.95,
    maximumPages: 5,
    maximumCharacters: 20000,
  });
describe("upload-first policy metadata", () => {
  it("derives technical placeholders idempotently without requesting business metadata", () => {
    const input = {
      type: "policy",
      documentType: "policy",
      fileName: "policy.pdf",
      mediaType: "application/pdf",
      byteSize: 100,
      sha256: "a".repeat(64),
    };
    const first = documentSchema.parse(input);
    assert.deepEqual(first, documentSchema.parse(input));
    assert.equal(first.type, "policy");
    if (first.type !== "policy") throw new Error("Expected policy");
    assert.equal(first.uploadFirst, true);
    assert.equal(first.policyKey, `upload-${input.sha256}`);
    assert.equal(first.policyVersion, "pending");
    assert.equal(
      documentSchema.safeParse({ ...input, organizationId: "forged" }).success,
      false,
    );
    assert.equal(
      documentSchema.safeParse({ ...input, byteSize: 21 * 1024 * 1024 })
        .success,
      false,
    );
    assert.equal(
      documentSchema.safeParse({ ...input, policyKey: "partial" }).success,
      false,
    );
  });
  it("extracts labelled values with exact page/block provenance and keeps optional values unknown", () => {
    const result = extract([
      "Policy title: SME Lending Policy",
      "Policy Reference: CR-SME-014",
      "Version: 3.2",
      "Loan Product: SME Term Loan",
      "Effective Date: 01 April 2026",
    ]);
    assert.equal(result.title.value, "SME Lending Policy");
    assert.equal(result.policyReference.value, "CR-SME-014");
    assert.equal(result.version.value, "3.2");
    assert.equal(result.effectiveFrom.value, "2026-04-01");
    assert.deepEqual(result.effectiveUntil.issues, []);
    assert.equal(result.effectiveUntil.value, null);
    assert.equal(
      result.version.evidence[0]?.method,
      MetadataMethod.DETERMINISTIC,
    );
    assert.equal(result.version.evidence[0]?.pageNumber, 1);
    assert.equal(result.version.evidence[0]?.quote, "Version: 3.2");
    assert.ok(result.version.evidence[0]?.sourceBlockIds.length);
  });
  it("requires exceptions for conflicts, missing values, invalid dates and low OCR confidence", () => {
    const result = extract([
      "Version: 3.2",
      "Version: 4.0",
      "Effective Date: 01/04/2026",
    ]);
    assert.equal(result.version.value, null);
    assert.ok(result.version.issues.includes("CONFLICTING_VALUES"));
    assert.ok(
      result.effectiveFrom.issues.includes("INVALID_OR_AMBIGUOUS_DATE"),
    );
    assert.ok(result.policyReference.issues.includes("MISSING_REQUIRED_VALUE"));
    assert.equal(metadataDate("31 February 2026"), null);
    const low = extractPolicyMetadata({
      document: sampleDocument([
        sampleElement("Version: 3.2", { confidence: 70 }),
      ]),
      threshold: 0.95,
      maximumPages: 5,
      maximumCharacters: 1000,
    });
    assert.ok(low.version.issues.includes("LOW_CONFIDENCE"));
  });
});
