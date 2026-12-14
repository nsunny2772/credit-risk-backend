import assert from "node:assert/strict";

import { describe, it } from "mocha";

import { createApp } from "@src/app";
import { loadConfig } from "@config";
import { withServer } from "@tests/http-test-server";

const app = (env: NodeJS.ProcessEnv = {}) =>
  createApp({
    database: { configured: false, check: async () => false },
    config: loadConfig({
      APPLICATION_MODE: "legacy_demo",
      LOG_LEVEL: "silent",
      ...env,
    }),
  });

describe("backend middleware", () => {
  it("permits idempotent assessment, investigation and retry preflights only for the configured origin", async () => {
    await withServer(
      app({ ALLOWED_ORIGIN: "https://workbench.example" }),
      async (base) => {
        for (const path of [
          "/api/cases/C-2084/assessments",
          "/api/cases/C-2084/investigations",
          "/api/cases/C-2084/investigations/00000000-0000-4000-8000-000000000000/retry",
        ]) {
          for (const origin of [
            "https://workbench.example",
            "https://unrelated.example",
          ]) {
            const response = await fetch(`${base}${path}`, {
              method: "OPTIONS",
              headers: {
                Origin: origin,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers":
                  "content-type,idempotency-key",
              },
            });
            assert.equal(response.status, 204);
            assert.equal(
              response.headers.get("access-control-allow-origin"),
              origin === "https://workbench.example" ? origin : null,
            );
            const headers = (
              response.headers.get("access-control-allow-headers") ?? ""
            )
              .toLowerCase()
              .split(",")
              .map((value) => value.trim());
            assert.ok(headers.includes("idempotency-key"));
            assert.ok(headers.includes("content-type"));
            assert.ok(headers.includes("authorization"));
            assert.ok(!headers.includes("*"));
          }
        }
      },
    );
  });
  it("sets security headers and a server-generated request ID", async () => {
    await withServer(app(), async (base) => {
      const result = await fetch(`${base}/health`);
      assert.equal(result.headers.get("x-content-type-options"), "nosniff");
      assert.equal(result.headers.get("x-frame-options"), "SAMEORIGIN");
      const policy = result.headers.get("content-security-policy") ?? "";
      assert.ok(policy.includes("script-src 'self'"));
      assert.ok(!policy.includes("upgrade-insecure-requests"));
      assert.match(result.headers.get("x-request-id") ?? "", /^[a-f0-9-]{36}$/);
      assert.equal(result.headers.get("x-powered-by"), null);
    });
  });
  it("allows configured frontend preflights without allowing arbitrary origins", async () => {
    await withServer(
      app({ ALLOWED_ORIGIN: "https://workbench.example" }),
      async (base) => {
        const allowed = await fetch(`${base}/api/cases`, {
          method: "OPTIONS",
          headers: {
            Origin: "https://workbench.example",
            "Access-Control-Request-Method": "POST",
          },
        });
        assert.equal(allowed.status, 204);
        assert.equal(
          allowed.headers.get("access-control-allow-origin"),
          "https://workbench.example",
        );
        const other = await fetch(`${base}/health`, {
          headers: { Origin: "https://unrelated.example" },
        });
        assert.equal(other.headers.get("access-control-allow-origin"), null);
      },
    );
  });
  it("limits API traffic while keeping health checks available", async () => {
    await withServer(app({ RATE_LIMIT_MAX: "1" }), async (base) => {
      await fetch(`${base}/api/missing`);
      const limited = await fetch(`${base}/api/missing`);
      assert.equal(limited.status, 429);
      const body = await limited.json();
      assert.equal(body.error.code, "RATE_LIMITED");
      assert.ok(limited.headers.get("retry-after"));
      assert.equal(body.requestId, limited.headers.get("x-request-id"));
      assert.equal((await fetch(`${base}/health`)).status, 200);
    });
  });
  it("returns safe JSON parsing errors with request IDs", async () => {
    await withServer(app(), async (base) => {
      const result = await fetch(`${base}/api/cases`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: '{"secret":',
      });
      assert.equal(result.status, 400);
      const body = await result.json();
      assert.equal(body.error.code, "INVALID_REQUEST");
      assert.equal(body.requestId, result.headers.get("x-request-id"));
      assert.ok(!JSON.stringify(body).includes("secret"));
    });
  });
  it("validates middleware settings without echoing environment values", () => {
    assert.throws(
      () =>
        loadConfig({ APPLICATION_MODE: "legacy_demo", RATE_LIMIT_MAX: "-1" }),
      /Invalid environment configuration/,
    );
    assert.throws(
      () =>
        loadConfig({ APPLICATION_MODE: "legacy_demo", ALLOWED_ORIGIN: "*" }),
      /Invalid environment configuration/,
    );
  });
});
