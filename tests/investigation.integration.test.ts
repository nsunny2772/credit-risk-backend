import assert from "node:assert/strict";
import type { Server } from "node:http";
import { setTimeout as delay } from "node:timers/promises";

import { v4 as uuid } from "uuid";

import { createApp } from "@src/app";
import { loadConfig } from "@config";
import { createDatabase } from "@connection/database";
import type { InvestigationRun } from "@models/investigation.model";
import createInvestigationRepository from "@repositories/investigation.repository";

const url = process.env.INVESTIGATION_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite("investigation PostgreSQL and HTTP integration", function () {
  this.timeout(15000);
  it("persists parallel outcomes, independent retries, one follow-up and immutable audit", async () => {
    const parsed = new URL(url!);
    assert.ok(
      ["localhost", "127.0.0.1"].includes(parsed.hostname) &&
        parsed.pathname.startsWith("/credit_risk_day3"),
      "Use only an isolated local Day 3 test database",
    );
    const database = createDatabase(url!);
    const originalFetch = globalThis.fetch;
    let failCashFlow = true;
    let proposeFollowUp = false;
    globalThis.fetch = async (target, init) => {
      if (String(target) !== "https://api.x.ai/v1/responses")
        return originalFetch(target, init);
      const body = JSON.parse(String(init?.body));
      const cash = body.instructions.includes("You are the cash-flow agent");
      if (cash && failCashFlow)
        return new Response("test-only provider failure", { status: 503 });
      const history = body.input as Record<string, unknown>[];
      const outputs = history.filter(
        (row) => row.type === "function_call_output",
      );
      const names = cash
        ? ["get_statement_coverage", "get_statement_activity"]
        : ["get_loan_schedule", "get_repayments", "find_unallocated_transfer"];
      const name = names[outputs.length] ?? "submit_findings";
      let args: unknown = {};
      if (name === "submit_findings") {
        const source = outputs.find(
          (row) =>
            row.call_id ===
            (cash ? "get_statement_coverage" : "find_unallocated_transfer"),
        )!;
        const rows = JSON.parse(
          JSON.parse(source.output as string).content[0].text,
        ).data as { id: string; sourceRef: string | null; status: string }[];
        const record = rows.find((row) =>
          cash ? row.status === "missing" : row.status === "unallocated",
        )!;
        args = {
          findings: [
            {
              summary: cash
                ? "August statement is missing; activity is unknown"
                : "Unallocated transfer needs allocation verification",
              conclusion: "needs_verification",
              citations: [
                {
                  kind: "record",
                  collection: cash ? "statements" : "transfers",
                  recordId: record.id,
                  sourceRef: record.sourceRef,
                },
              ],
              openQuestions: [
                "Can the analyst verify the supporting evidence?",
              ],
              ...(!cash && proposeFollowUp
                ? {
                    followUp: {
                      to: "cash_flow",
                      question:
                        "Check statement coverage for the account receiving the unallocated transfer",
                    },
                  }
                : {}),
            },
          ],
        };
      }
      return new Response(
        JSON.stringify({
          status: "completed",
          output: [
            {
              type: "function_call",
              call_id: name,
              name,
              arguments: JSON.stringify(args),
            },
          ],
        }),
      );
    };
    let server: Server | undefined;
    try {
      const app = createApp({
        database,
        config: loadConfig({
          APPLICATION_MODE: "legacy_demo",
          NODE_ENV: "test",
          INVESTIGATIONS_ENABLED: "true",
          XAI_API_KEY: "test-only",
          XAI_MODEL: "test-model",
          RATE_LIMIT_MAX: "10000",
        }),
      });
      server = app.listen(0, "127.0.0.1");
      await new Promise<void>((resolve, reject) => {
        server!.once("listening", resolve);
        server!.once("error", reject);
      });
      const address = server.address();
      assert.ok(address && typeof address !== "string");
      const base = `http://127.0.0.1:${address.port}/api/cases/C-2084/investigations`;
      const post = async (path: string, body: unknown, key = uuid()) => {
        const response = await originalFetch(path, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": key,
          },
          body: JSON.stringify(body),
        });
        assert.equal(response.status, 202, await response.clone().text());
        return (await response.json()) as InvestigationRun;
      };
      const settled = async (id: string) => {
        for (let i = 0; i < 100; i++) {
          const response = await originalFetch(`${base}/${id}`);
          assert.equal(response.status, 200);
          const run = (await response.json()) as InvestigationRun;
          if (run.completedAt) return run;
          await delay(20);
        }
        assert.fail("Investigation did not settle");
      };
      const key = uuid();
      const initial = await post(base, {}, key);
      assert.equal((await post(base, {}, key)).id, initial.id);
      const failed = await settled(initial.id);
      assert.equal(failed.agents.repayment.status, "completed");
      assert.equal(failed.agents.cash_flow.status, "failed");
      failCashFlow = false;
      const retryKey = uuid();
      const retryBody = {
        agent: "cash_flow",
        failedAttemptId: failed.agents.cash_flow.id,
      };
      await post(`${base}/${initial.id}/retry`, retryBody, retryKey);
      await post(`${base}/${initial.id}/retry`, retryBody, retryKey);
      const retried = await settled(initial.id);
      assert.deepEqual(retried.agents.repayment, failed.agents.repayment);
      assert.equal(retried.agents.cash_flow.status, "completed");
      proposeFollowUp = true;
      const next = await post(base, {});
      const followed = await settled(next.id);
      assert.equal(followed.followUp?.to, "cash_flow");
      const events = await database.query<{
        event: { detail: { type: string } };
      }>(
        "SELECT event FROM credit_risk.investigation_events WHERE run_id=$1 ORDER BY sequence",
        [next.id],
      );
      assert.equal(
        events.rows.filter((row) => row.event.detail.type === "follow_up")
          .length,
        1,
      );
      await assert.rejects(
        database.query(
          "DELETE FROM credit_risk.investigation_events WHERE run_id=$1",
          [next.id],
        ),
        /append-only/,
      );
      const foreign = await originalFetch(
        base.replace("C-2084", "C-9999") + `/${next.id}`,
      );
      assert.equal(foreign.status, 403);
      const invalid = await originalFetch(base, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": uuid(),
        },
        body: JSON.stringify({ evidence: {} }),
      });
      assert.equal(invalid.status, 400);
      await database.query(
        "UPDATE credit_risk.review_cases SET status='closed' WHERE id='C-2084'",
      );
      try {
        const denied = await originalFetch(`${base}/${next.id}`);
        assert.equal(denied.status, 403);
      } finally {
        await database.query(
          "UPDATE credit_risk.review_cases SET status='open' WHERE id='C-2084'",
        );
      }
      const repository = createInvestigationRepository(database);
      const preserved = structuredClone(followed.agents.repayment);
      await repository.change("C-2084", next.id, (state) => {
        state.run.completedAt = null;
        Object.assign(state.run.agents.cash_flow, {
          status: "running",
          startedAt: "2000-01-01T00:00:00Z",
          completedAt: null,
        });
        return { type: "test_interruption" };
      });
      const recovered = await repository.find("C-2084", next.id);
      assert.equal(recovered.agents.cash_flow.status, "failed");
      assert.equal(recovered.agents.cash_flow.error?.code, "INTERRUPTED");
      assert.deepEqual(recovered.agents.repayment, preserved);
      assert.ok(recovered.completedAt);
    } finally {
      globalThis.fetch = originalFetch;
      if (server)
        await new Promise<void>((resolve) => {
          server!.close(() => resolve());
          server!.closeAllConnections();
        });
      await database.close();
    }
  });
});
