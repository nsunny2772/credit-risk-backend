import assert from "node:assert/strict";

import { describe, it } from "mocha";
import { v4 as uuid } from "uuid";

import { createApp } from "@src/app";
import { loadConfig } from "@config";
import { createDatabase } from "@connection/database";
import createInvestigationRepository from "@repositories/investigation.repository";
import createWorkbenchRepository from "@repositories/workbench.repository";
import createWorkbenchService from "@services/workbench.service";
import { withServer } from "@tests/http-test-server";

describe("workbench read boundaries", () => {
  it("does not report a configured regulatory check without its verified source", async () => {
    const db = { configured: false, check: async () => false };
    const service = createWorkbenchService(
      createWorkbenchRepository(db),
      async () => [],
    );
    assert.deepEqual(
      (await service.policyConfiguration()).map((row) => row.status),
      ["not_configured", "not_configured"],
    );
    assert.throws(() => service.activity("../case"), { code: "INVALID_ID" });
    assert.throws(() => service.investigationEvent("C-2084", "1 OR 1=1"), {
      code: "INVALID_ID",
    });
    await assert.rejects(service.portfolio(), { code: "DATABASE_UNAVAILABLE" });
  });
});

const url = process.env.EVIDENCE_TEST_DATABASE_URL;
(url && process.env.OCR_TEST_PYTHON ? describe : describe.skip)(
  "workbench PostgreSQL and HTTP read model",
  function () {
    this.timeout(15000);
    it("shows current portfolio/queue state and exact historical investigation event snapshots", async () => {
      const target = new URL(url!);
      assert.ok(
        ["127.0.0.1", "localhost"].includes(target.hostname) &&
          target.pathname.startsWith("/credit_risk_day4"),
      );
      const db = createDatabase(url!);
      try {
        const repository = createInvestigationRepository(db);
        const created = await repository.create(
          "C-2084",
          uuid(),
          "synthetic-audit-test",
        );
        await repository.change("C-2084", created.run.id, (state) => {
          const attempt = state.run.agents.repayment;
          const transfer = state.run.inputs.evidence.transfers[0]!;
          attempt.status = "completed";
          attempt.completedAt = new Date().toISOString();
          attempt.findings = [
            {
              id: uuid(),
              summary: "Original synthetic audit finding",
              conclusion: "needs_verification",
              citations: [
                {
                  kind: "record",
                  collection: "transfers",
                  recordId: transfer.id,
                  sourceRef: transfer.sourceRef,
                },
              ],
              openQuestions: ["Verify transfer allocation"],
            },
          ];
          return { type: "agent_completed", agent: "repayment" };
        });
        await withServer(
          createApp({
            database: db,
            config: loadConfig({
              APPLICATION_MODE: "legacy_demo",
              LOG_LEVEL: "silent",
            }),
          }),
          async (base) => {
            const portfolio = await (
              await fetch(`${base}/api/portfolio`)
            ).json();
            assert.equal(portfolio.borrowers[0].overduePaise, "2400000");
            assert.equal(portfolio.borrowers[0].daysOverdue, 96);
            assert.equal(portfolio.borrowers[0].missingStatementMonths, 0);
            const queue = await (
              await fetch(`${base}/api/review-queue`)
            ).json();
            assert.equal(queue.cases[0].unallocatedTransferCount, 1);
            assert.equal(queue.requests[0].status, "fulfilled");
            assert.equal(queue.requests[0].documentCount, 1);
            const configuration = await (
              await fetch(`${base}/api/policies/configuration`)
            ).json();
            assert.equal(configuration.checks[0].status, "configured");
            assert.equal(configuration.checks[0].assessmentDate, "2026-09-04");
            assert.equal(configuration.checks[1].status, "not_configured");
            const activity = await (
              await fetch(`${base}/api/cases/C-2084/activity`)
            ).json();
            for (const kind of [
              "case_opened",
              "assessment_recorded",
              "statement_requested",
              "statement_uploaded",
              "extraction_succeeded",
              "statement_verified",
              "investigation_agent_completed",
            ])
              assert.ok(
                activity.events.some(
                  (event: { kind: string }) => event.kind === kind,
                ),
                kind,
              );
            const event = activity.events.find(
              (row: { kind: string }) =>
                row.kind === "investigation_agent_completed",
            );
            await repository.change("C-2084", created.run.id, (state) => {
              state.run.agents.repayment.findings[0]!.summary =
                "Later synthetic audit finding";
              state.run.completedAt = new Date().toISOString();
              return { type: "settled" };
            });
            const snapshot = await (
              await fetch(
                `${base}/api/cases/C-2084/investigation-events/${event.detail.eventSequence}`,
              )
            ).json();
            assert.equal(
              snapshot.run.agents.repayment.findings[0].summary,
              "Original synthetic audit finding",
            );
            assert.equal(
              (
                await fetch(
                  `${base}/api/cases/C-9999/investigation-events/${event.detail.eventSequence}`,
                )
              ).status,
              404,
            );
            assert.equal(
              (await fetch(`${base}/api/cases/C-9999/activity`)).status,
              404,
            );
            const global = await (await fetch(`${base}/api/activity`)).json();
            assert.ok(global.events.length > 0);
            assert.equal(global.limit, 200);
          },
        );
      } finally {
        await db.close();
      }
    });
  },
);
