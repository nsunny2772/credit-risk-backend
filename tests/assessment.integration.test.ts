import assert from "node:assert/strict";

import { createDatabase } from "@connection/database";
import { loadConfig } from "@config";
import type { SavedAssessment } from "@models/assessment.model";
import createAssessmentRepository from "@repositories/assessment.repository";
import { createApp } from "@src/app";
import { withServer } from "@tests/http-test-server";

const connectionString = process.env.TEST_DATABASE_URL;

(connectionString ? describe : describe.skip)(
  "assessment PostgreSQL integration",
  () => {
    const database = createDatabase(connectionString ?? "");
    const repository = createAssessmentRepository(database);
    const key = async () =>
      (
        await database.query<{ key: string }>(
          "SELECT gen_random_uuid()::text AS key",
        )
      ).rows[0]!.key;

    before(() => {
      const url = new URL(connectionString!);
      assert.ok(
        ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname),
        "Integration tests require isolated localhost PostgreSQL",
      );
      assert.ok(
        url.pathname.startsWith("/credit_risk_day2"),
        "Use a disposable credit_risk_day2 database",
      );
    });
    after(async () => database.close());

    it("serializes duplicate requests and scopes snapshot reads to the case", async () => {
      await withServer(
        createApp({
          database,
          config: loadConfig({
            APPLICATION_MODE: "legacy_demo",
            LOG_LEVEL: "silent",
          }),
        }),
        async (base) => {
          const requestKey = await key();
          const results = await Promise.all(
            Array.from({ length: 3 }, () =>
              fetch(`${base}/api/cases/C-2084/assessments`, {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  "Idempotency-Key": requestKey,
                },
                body: "{}",
              }),
            ),
          );
          assert.deepEqual(
            results.map((r) => r.status).sort(),
            [200, 200, 201],
          );
          const snapshots = await Promise.all(
            results.map((r) => r.json() as Promise<SavedAssessment>),
          );
          assert.equal(new Set(snapshots.map((r) => r.id)).size, 1);
          assert.equal(snapshots[0]!.results.status, "criterion_met");
          assert.equal(snapshots[0]!.results.axisCheck, "not_configured");
          assert.equal(
            snapshots[0]!.results.observations.find(
              (row) => row.period === "2026-08-01",
            )?.inflowPaise,
            null,
          );
          assert.equal(
            (
              await fetch(
                `${base}/api/cases/C-9999/assessments/${snapshots[0]!.id}`,
              )
            ).status,
            404,
          );
          assert.equal(
            (
              await fetch(
                `${base}/api/cases/C-2084/assessments/${snapshots[0]!.id}`,
              )
            ).status,
            200,
          );
        },
      );
    });

    it("prevents modifying or deleting saved results and policy versions", async () => {
      const { assessment } = await repository.create("C-2084", await key());
      await assert.rejects(
        database.query(
          "UPDATE credit_risk.assessments SET results = $1 WHERE id = $2",
          ["{}", assessment.id],
        ),
        /append-only/,
      );
      await assert.rejects(
        database.query("DELETE FROM credit_risk.assessments WHERE id = $1", [
          assessment.id,
        ]),
        /append-only/,
      );
      await assert.rejects(
        database.query(
          "UPDATE credit_risk.policy_versions SET passage = $1 WHERE id = $2",
          ["changed", assessment.policyVersionId],
        ),
        /append-only/,
      );
      const original = await repository.find("C-2084", assessment.id);
      assert.deepEqual(original, assessment);
    });

    it("changes the overdue result only after verified ledger evidence and a fresh run", async () => {
      const original = (await repository.create("C-2084", await key()))
        .assessment;
      const id = `TEST-${await key()}`;
      try {
        await database.query(
          "INSERT INTO credit_risk.repayments VALUES ($1, 'I-1-2026-05', 2400000, '2026-08-28', '2026-09-04T12:00:00Z', $2)",
          [id, `synthetic:verified-ledger/${id}`],
        );
        const updated = (await repository.create("C-2084", await key()))
          .assessment;
        assert.equal(updated.results.status, "criterion_not_met");
        assert.equal(updated.results.overduePaise, "0");
        assert.equal(
          updated.inputs.evidence.transfers[0]!.status,
          "unallocated",
        );
        assert.equal(
          (await repository.find("C-2084", original.id))!.results.status,
          "criterion_met",
        );
        assert.equal(
          (await repository.find(
            "C-2084",
            original.id,
          ))!.inputs.evidence.repayments.some((row) => row.id === id),
          false,
        );
      } finally {
        await database.query(
          "DELETE FROM credit_risk.repayments WHERE id = $1",
          [id],
        );
        await repository.create("C-2084", await key());
      }
    });
  },
);
