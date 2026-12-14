import assert from "node:assert/strict";

import { describe, it } from "mocha";

import { createApp } from "@src/app";
import { loadConfig } from "@config";
import { createDatabase } from "@connection/database";
import createEvidenceRequestService from "@services/evidence-request.service";
import { withServer } from "@tests/http-test-server";

const database = { configured: false, check: async () => false };

describe("evidence request boundary", () => {
  it("keeps synthetic writes disabled by default", async () => {
    await withServer(
      createApp({
        database,
        config: loadConfig({
          APPLICATION_MODE: "legacy_demo",
          LOG_LEVEL: "silent",
        }),
      }),
      async (base) => {
        assert.equal(
          (await fetch(`${base}/api/cases/C-2084/evidence-requests`)).status,
          503,
        );
      },
    );
  });

  it("rejects caller-supplied borrower, case and verification fields before database access", async () => {
    const service = createEvidenceRequestService(
      {
        list: async () => assert.fail("unexpected read"),
        create: async () => assert.fail("unexpected write"),
      },
      true,
    );
    for (const field of [
      "borrowerId",
      "caseId",
      "verifiedAt",
      "status",
      "amountPaise",
    ]) {
      assert.throws(
        () =>
          service.create(
            "C-2084",
            { statementId: "S-2026-08", [field]: "overridden" },
            "ad04c7a8-a39e-49fe-8156-4f8cf6874e02",
          ),
        { code: "INVALID_REQUEST" },
      );
    }
    assert.throws(
      () => service.create("C-2084", { statementId: "S-2026-08" }, undefined),
      { code: "INVALID_REQUEST_KEY" },
    );
    assert.throws(() => service.list("../other"), { code: "INVALID_ID" });
  });
});

const url = process.env.EVIDENCE_TEST_DATABASE_URL;
(url ? describe : describe.skip)("evidence request PostgreSQL and HTTP", () => {
  it("persists one missing-period request, rejects foreign periods and preserves financial evidence", async () => {
    const parsed = new URL(url!);
    assert.ok(
      ["localhost", "127.0.0.1"].includes(parsed.hostname) &&
        parsed.pathname.startsWith("/credit_risk_day4"),
      "Use an isolated local Day 4 database",
    );
    const db = createDatabase(url!);
    try {
      const before = (
        await db.query(
          "SELECT (SELECT count(*) FROM credit_risk.repayments)::int AS repayments, (SELECT status FROM credit_risk.statement_periods WHERE id='S-2026-08') AS status, (SELECT status FROM credit_risk.transfers WHERE id='T-24000') AS transfer",
        )
      ).rows[0];
      await withServer(
        createApp({
          database: db,
          config: loadConfig({
            APPLICATION_MODE: "legacy_demo",
            EVIDENCE_ENABLED: "true",
            LOG_LEVEL: "silent",
          }),
        }),
        async (base) => {
          const endpoint = `${base}/api/cases/C-2084/evidence-requests`;
          const post = (statementId: string, key: string) =>
            fetch(endpoint, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "Idempotency-Key": key,
              },
              body: JSON.stringify({ statementId }),
            });
          const key = "ad04c7a8-a39e-49fe-8156-4f8cf6874e02";
          const response = await post("S-2026-08", key);
          assert.equal(response.status, 201);
          const request = await response.json();
          const replay = await post("S-2026-08", key);
          assert.equal(replay.status, 200);
          assert.equal((await replay.json()).id, request.id);
          assert.equal((await post("other-period", key)).status, 409);
          assert.equal(
            (await post("other-period", "28a4dfa9-431a-42f3-afde-226532ee6517"))
              .status,
            404,
          );
          assert.equal(
            (await post("S-2026-07", "bd852956-f395-4ecd-b031-e219eb427995"))
              .status,
            409,
          );
          assert.equal(
            (await fetch(`${base}/api/cases/C-9999/evidence-requests`)).status,
            404,
          );
          const listing = await (await fetch(endpoint)).json();
          assert.equal(listing.requests.length, 1);
          assert.equal(listing.requests[0].status, "open");
        },
      );
      const after = (
        await db.query(
          "SELECT (SELECT count(*) FROM credit_risk.repayments)::int AS repayments, (SELECT status FROM credit_risk.statement_periods WHERE id='S-2026-08') AS status, (SELECT status FROM credit_risk.transfers WHERE id='T-24000') AS transfer",
        )
      ).rows[0];
      assert.deepEqual(after, before);
    } finally {
      await db.close();
    }
  });
});
