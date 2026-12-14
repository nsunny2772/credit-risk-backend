import assert from "node:assert/strict";

import createPolicyRepository from "@repositories/policy.repository";

describe("policy retrieval", () => {
  it("rejects empty and oversized searches before querying", async () => {
    const repository = createPolicyRepository({
      configured: false,
      check: async () => false,
    });
    await assert.rejects(repository.search(" "), /1 and 500/);
    await assert.rejects(repository.search("a".repeat(501)), /1 and 500/);
  });

  it("requires both an ID and exact version", async () => {
    const repository = createPolicyRepository({
      configured: false,
      check: async () => false,
    });
    await assert.rejects(repository.exact("policy", ""), /ID and version/);
  });

  it("reports database unavailability without returning invented passages", async () => {
    const repository = createPolicyRepository({
      configured: false,
      check: async () => false,
    });
    await assert.rejects(repository.search("overdue"), /unavailable/);
  });
});
