import assert from "node:assert/strict";

import express from "express";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";

import { createApp } from "@src/app";
import { loadConfig } from "@config";
import { errorHandler } from "@middlewares/error-handler";
import { applicationSchema } from "@models/underwriting.model";
import type { AppDatabase } from "@repositories/borrower.repository";
import { createUnderwritingRoutes } from "@routes/underwriting.routes";
import createIdentityService from "@services/identity.service";
import createTenantService from "@services/tenant.service";
import { withServer } from "@tests/http-test-server";

const unavailable: AppDatabase = {
  configured: false,
  check: async () => false,
};
const organizationId = "4c7bc592-bab3-47c9-bf11-e606b2ca2c81";
describe("underwriting workspace and boundaries", () => {
  it("defaults to underwriting and never exposes legacy demo records", async () => {
    await withServer(
      createApp({
        database: unavailable,
        config: loadConfig({ LOG_LEVEL: "silent" }),
      }),
      async (base) => {
        assert.equal((await fetch(base + "/api/borrowers")).status, 404);
        assert.equal(
          (await fetch(base + "/api/underwriting/organizations")).status,
          404,
        );
        const platform = await (await fetch(base + "/api/platform")).json();
        assert.equal(platform.mode, "underwriting");
        assert.equal(platform.retrieval, "pgvector");
        assert.equal(platform.authentication, "local_operator");
        assert.equal(platform.operatorVerified, false);
        const workspace = await fetch(base + "/api/underwriting/workspace");
        assert.equal(workspace.status, 503);
        assert.equal(
          (await workspace.json()).error.code,
          "DATABASE_UNAVAILABLE",
        );
      },
    );
  });
  it("verifies signed short-lived identity and discards caller roles and tenant claims", async () => {
    const { privateKey, publicKey } = await generateKeyPair("EdDSA");
    const keys = createLocalJWKSet({
      keys: [{ ...(await exportJWK(publicKey)), kid: "test", alg: "EdDSA" }],
    });
    const config = loadConfig({
      AUTH_ISSUER: "https://auth.example.test",
      AUTH_AUDIENCE: "underwriting",
    });
    const sign = (issuer: string, expired = false) =>
      new SignJWT({ role: "owner", organizationId: "forged" })
        .setProtectedHeader({ alg: "EdDSA", kid: "test" })
        .setSubject("user-a")
        .setIssuer(issuer)
        .setAudience("underwriting")
        .setIssuedAt()
        .setExpirationTime(expired ? "0s" : "5m")
        .sign(privateKey);
    const verify = createIdentityService(config, keys);
    assert.deepEqual(
      await verify("Bearer " + (await sign(config.authIssuer))),
      { subject: "user-a" },
    );
    await assert.rejects(
      verify("Bearer " + (await sign("https://wrong.example.test"))),
      /invalid or expired/,
    );
    await assert.rejects(
      verify("Bearer " + (await sign(config.authIssuer, true))),
      /invalid or expired/,
    );
    await assert.rejects(verify("Bearer invented-token"), /invalid or expired/);
  });
  it("validates IDs and amounts and reports missing database without requesting login", async () => {
    const app = express();
    app.use(express.json());
    app.use(
      createUnderwritingRoutes({
        database: unavailable,
        config: loadConfig({}),
      }),
    );
    app.use(errorHandler);
    await withServer(app, async (base) => {
      assert.equal(
        (await fetch(base + "/organizations/invalid/applications")).status,
        400,
      );
      const response = await fetch(
        base + `/organizations/${organizationId}/applications`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ organizationId, borrowerName: "Bad" }),
        },
      );
      assert.equal(response.status, 503);
    });
    assert.equal(
      applicationSchema.safeParse({
        borrowerName: "A",
        borrowerType: "company",
        productCode: "test",
        requestedAmountPaise: "0",
        termMonths: 12,
        purpose: "test",
        currency: "INR",
      }).success,
      false,
    );
  });
  it("fails closed without database transaction support", async () => {
    await assert.rejects(
      createTenantService(unavailable).authorized({
        identity: { subject: "a" },
        organizationId: organizationId,
        allowed: ["owner"],
        run: async () => undefined,
      }),
      /unavailable/,
    );
  });
});
