import assert from "node:assert/strict";

import { describe, it } from "mocha";

import type { HealthDatabase } from "@connection/database";
import { createApp } from "@src/app";
import { loadConfig } from "@config";
import { withServer } from "@tests/http-test-server";

const app = (
  database: HealthDatabase = { configured: false, check: async () => false },
) =>
  createApp({
    database,
    config: loadConfig({
      APPLICATION_MODE: "legacy_demo",
      LOG_LEVEL: "silent",
    }),
  });

describe("API", () => {
  it("serves liveness without a database", async () => {
    await withServer(app(), async (base) => {
      const result = await fetch(`${base}/health`);
      assert.equal(result.status, 200);
      assert.equal((await result.json()).status, "ok");
    });
  });
  it("reports optional database configuration", async () => {
    await withServer(app(), async (base) => {
      const result = await fetch(`${base}/health/ready`);
      assert.equal((await result.json()).database, "not_configured");
    });
  });
  it("checks a configured database", async () => {
    let checks = 0;
    const check = async () => {
      checks += 1;
      return true;
    };
    await withServer(app({ configured: true, check }), async (base) => {
      assert.equal((await fetch(`${base}/health/ready`)).status, 200);
      assert.equal(checks, 1);
    });
  });
  it("reports database outages without leaking details", async () => {
    await withServer(
      app({
        configured: true,
        check: async () => {
          throw new Error("secret");
        },
      }),
      async (base) => {
        const result = await fetch(`${base}/health/ready`);
        assert.equal(result.status, 503);
        assert.ok(!(await result.text()).includes("secret"));
      },
    );
  });
  it("returns structured 404 errors", async () => {
    await withServer(app(), async (base) => {
      const result = await fetch(`${base}/missing`);
      assert.equal(result.status, 404);
      assert.equal((await result.json()).error.code, "NOT_FOUND");
    });
  });
  it("rejects invalid ports", () => {
    assert.throws(
      () => loadConfig({ APPLICATION_MODE: "legacy_demo", PORT: "invalid" }),
      /Invalid environment configuration/,
    );
  });
  it("accepts quoted database URLs from Docker env files", () => {
    const url = "postgresql://user:password@example.invalid/app";
    assert.equal(
      loadConfig({ APPLICATION_MODE: "legacy_demo", DATABASE_URL: `"${url}"` })
        .databaseUrl,
      url,
    );
    assert.equal(
      loadConfig({ APPLICATION_MODE: "legacy_demo", DATABASE_URL: `'${url}'` })
        .databaseUrl,
      url,
    );
    assert.equal(
      loadConfig({ APPLICATION_MODE: "legacy_demo", DATABASE_URL: url })
        .databaseUrl,
      url,
    );
  });
});
