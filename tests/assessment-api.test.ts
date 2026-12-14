import assert from "node:assert/strict";

import { createApp } from "@src/app";
import { loadConfig } from "@config";
import { withServer } from "@tests/http-test-server";

describe("assessment request validation", () => {
  it("requires a UUID request key and server-owned evidence", async () => {
    const app = createApp({
      database: { configured: false, check: async () => false },
      config: loadConfig({
        APPLICATION_MODE: "legacy_demo",
        LOG_LEVEL: "silent",
      }),
    });
    await withServer(app, async (base) => {
      const url = `${base}/api/cases/C-2084/assessments`;
      let result = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      assert.equal(result.status, 400);
      result = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": "11111111-1111-4111-8111-111111111111",
        },
        body: '{"overduePaise":"0"}',
      });
      assert.equal(result.status, 400);
      result = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": "11111111-1111-4111-8111-111111111111",
        },
        body: "{}",
      });
      assert.equal(result.status, 503);
      assert.equal((await result.json()).error.code, "DATABASE_UNAVAILABLE");
    });
  });
});
