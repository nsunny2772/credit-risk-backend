import assert from "node:assert/strict";

import { PolicyVersionEntity } from "@src/entities/policyVersion.entity";
import {
  businessDate,
  policyApplicable,
  policyDisplayStatus,
} from "@utils/policy-applicability";
import createPolicyRagService from "@services/policyRag.service";
import type { PolicyAnswerProvider } from "@src/types/policy-rag.types";

const version = (input: Partial<PolicyVersionEntity> = {}) =>
  Object.assign(
    new PolicyVersionEntity(),
    {
      id: "one",
      policyKey: "RBI-SME",
      productCode: "SME",
      status: "approved",
      effectiveFrom: "2026-01-01",
      effectiveTo: null,
      approvedAt: new Date("2026-01-01T00:00:00Z"),
      retiredAt: null,
      supersedesVersionId: null,
    },
    input,
  );
describe("policy governance and historical applicability", () => {
  it("resolves replacements per loan product rather than retiring other scopes", () => {
    const first = version({ productCodes: ["SME", "WORKING_CAPITAL"] });
    const replacement = version({
      id: "two",
      productCodes: ["SME"],
      effectiveFrom: "2026-12-01",
    });
    assert.equal(
      policyApplicable({
        policy: first,
        versions: [first, replacement],
        date: "2026-12-14",
        productCode: "SME",
      }),
      false,
    );
    assert.equal(
      policyApplicable({
        policy: first,
        versions: [first, replacement],
        date: "2026-12-14",
        productCode: "WORKING_CAPITAL",
      }),
      true,
    );
    assert.equal(
      policyDisplayStatus({
        policy: first,
        versions: [first, replacement],
        date: "2026-12-14",
      }),
      "active",
    );
  });
  it("uses the Indian business date at the UTC boundary", () =>
    assert.equal(businessDate(new Date("2026-12-13T20:00:00Z")), "2026-12-14"));
  it("keeps the current version applicable until its replacement starts", () => {
    const first = version(),
      replacement = version({
        id: "two",
        effectiveFrom: "2026-12-20",
        supersedesVersionId: first.id,
        approvedAt: new Date("2026-12-10T00:00:00Z"),
      });
    assert.equal(
      policyApplicable({
        policy: first,
        versions: [first, replacement],
        date: "2026-12-19",
      }),
      true,
    );
    assert.equal(
      policyApplicable({
        policy: first,
        versions: [first, replacement],
        date: "2026-12-20",
      }),
      false,
    );
    assert.equal(
      policyApplicable({
        policy: replacement,
        versions: [first, replacement],
        date: "2026-12-20",
      }),
      true,
    );
    assert.equal(
      policyDisplayStatus({
        policy: first,
        versions: [first, replacement],
        date: "2026-12-20",
      }),
      "superseded",
    );
    assert.equal(
      policyDisplayStatus({
        policy: replacement,
        versions: [first, replacement],
        date: "2026-12-19",
      }),
      "approved_scheduled",
    );
  });
  it("does not supersede unrelated policies for the same product", () => {
    const first = version(),
      unrelated = version({
        id: "other",
        policyKey: "AXIS-SME",
        effectiveFrom: "2026-02-01",
      });
    assert.equal(
      policyApplicable({
        policy: first,
        versions: [first, unrelated],
        date: "2026-12-14",
      }),
      true,
    );
    assert.equal(
      policyDisplayStatus({
        policy: first,
        versions: [first, unrelated],
        date: "2026-12-14",
      }),
      "active",
    );
  });
  it("preserves historical applicability after retirement", () => {
    const policy = version({
      status: "retired",
      retiredAt: new Date("2026-12-14T05:00:00Z"),
    });
    assert.equal(
      policyApplicable({ policy, versions: [policy], date: "2026-12-13" }),
      true,
    );
    assert.equal(
      policyApplicable({ policy, versions: [policy], date: "2026-12-14" }),
      false,
    );
  });
  it("does not revive an older version when its effective successor retires", () => {
    const first = version(),
      replacement = version({
        id: "two",
        effectiveFrom: "2026-12-10",
        status: "retired",
        retiredAt: new Date("2026-12-14T00:00:00Z"),
      });
    assert.equal(
      policyApplicable({
        policy: first,
        versions: [first, replacement],
        date: "2026-12-15",
      }),
      false,
    );
  });
  it("ignores a future replacement retired before it ever took effect", () => {
    const first = version(),
      replacement = version({
        id: "two",
        effectiveFrom: "2026-12-20",
        status: "retired",
        retiredAt: new Date("2026-12-14T00:00:00Z"),
      });
    assert.equal(
      policyApplicable({
        policy: first,
        versions: [first, replacement],
        date: "2026-12-21",
      }),
      true,
    );
  });
  it("excludes drafts, rejected versions, expired versions and approvals made after the requested date", () => {
    for (const input of [
      { status: "draft" },
      { status: "rejected" },
      { effectiveTo: "2026-01-02" },
      { approvedAt: new Date("2026-12-15T00:00:00Z") },
    ]) {
      const policy = version(input);
      assert.equal(
        policyApplicable({ policy, versions: [policy], date: "2026-12-14" }),
        false,
      );
    }
  });
  it("returns insufficient evidence without invoking the LLM when no applicable policy exists", async () => {
    const provider: PolicyAnswerProvider = {
      configured: false,
      model: "explicit-test-double",
      answer: async () => {
        throw new Error("Model must not be called");
      },
    };
    const service = createPolicyRagService({
      retrieval: { search: async () => ({ profile: "fixture", passages: [] }) },
      provider,
    });
    const result = await service.answer({
      identity: { subject: "fixture" },
      organizationId: "fixture",
      productCode: "SME",
      query: "What is required?",
    });
    assert.equal(result.status, "insufficient_evidence");
    assert.deepEqual(result.claims, []);
  });
});
