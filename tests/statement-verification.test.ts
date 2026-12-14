import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import { describe, it } from "mocha";
import { v4 as uuid } from "uuid";

import { createApp } from "@src/app";
import { loadConfig } from "@config";
import { createDatabase } from "@connection/database";
import { verificationInputSchema } from "@models/statement-verification.model";
import { withServer } from "@tests/http-test-server";

const values = () => ({
  borrowerId: "B-2084",
  accountId: "A-2084",
  period: "2026-08-01",
  currency: "INR",
  openingPaise: "4000000",
  closingPaise: "6500000",
  transactions: [
    {
      bookedOn: "2026-08-10",
      amountPaise: "8600000",
      description: "Customer receipts",
      page: 1,
      row: 1,
    },
    {
      bookedOn: "2026-08-20",
      amountPaise: "-8500000",
      description: "Supplier payment",
      page: 1,
      row: 2,
    },
    {
      bookedOn: "2026-08-28",
      amountPaise: "2400000",
      description: "Transfer SYN-UTR-24000",
      page: 1,
      row: 3,
    },
  ],
});

describe("statement verification boundary", () => {
  it("requires explicit confirmation, reconciled paise, valid dates and unique source rows", () => {
    const payload = { ...values(), extractionId: uuid(), confirmed: true };
    assert.ok(verificationInputSchema.safeParse(payload).success);
    for (const bad of [
      { ...payload, confirmed: false },
      { ...payload, verifiedAt: "2026-09-04T00:00:00Z" },
      { ...payload, openingPaise: "abc" },
      { ...payload, closingPaise: "6500001" },
      {
        ...payload,
        transactions: [{ ...payload.transactions[0], amountPaise: "NaN" }],
      },
      {
        ...payload,
        transactions: [{ ...payload.transactions[0], bookedOn: "2026-02-30" }],
      },
      {
        ...payload,
        transactions: [{ ...payload.transactions[0], bookedOn: "2026-09-01" }],
      },
      {
        ...payload,
        transactions: [payload.transactions[0], payload.transactions[0]],
      },
    ])
      assert.equal(verificationInputSchema.safeParse(bad).success, false);
  });
});

const url = process.env.EVIDENCE_TEST_DATABASE_URL;
const python = process.env.OCR_TEST_PYTHON;
(url && python ? describe : describe.skip)(
  "verified statement to reassessment PostgreSQL and HTTP",
  function () {
    this.timeout(30000);
    it("updates coverage and observations only after review, preserving prior results and overdue evidence", async () => {
      const target = new URL(url!);
      assert.ok(
        ["127.0.0.1", "localhost"].includes(target.hostname) &&
          target.pathname.startsWith("/credit_risk_day4"),
      );
      const db = createDatabase(url!);
      try {
        await withServer(
          createApp({
            database: db,
            config: loadConfig({
              APPLICATION_MODE: "legacy_demo",
              EVIDENCE_ENABLED: "true",
              LOG_LEVEL: "silent",
              RATE_LIMIT_MAX: "1000",
            }),
          }),
          async (base) => {
            const source = (
              await db.query<{ document_id: string; id: string }>(
                "SELECT document_id::text,id::text FROM credit_risk.statement_extractions WHERE status='succeeded' ORDER BY completed_at DESC LIMIT 1",
              )
            ).rows[0];
            assert.ok(source, "Run the real OCR integration first");
            const beforeRepayments = (
              await db.query("SELECT * FROM credit_risk.repayments ORDER BY id")
            ).rows;
            const createAssessment = async () => {
              const response = await fetch(
                `${base}/api/cases/C-2084/assessments`,
                {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                    "Idempotency-Key": uuid(),
                  },
                  body: "{}",
                },
              );
              assert.equal(response.status, 201);
              return response.json();
            };
            const earlier = await createAssessment();
            const earlierAugust = earlier.results.observations.find(
              (row: { statementId: string }) => row.statementId === "S-2026-08",
            );
            assert.equal(earlierAugust.status, "pending_verification");
            assert.equal(earlierAugust.inflowPaise, null);
            const endpoint = `${base}/api/cases/C-2084/documents/${source.document_id}/verifications`;
            const payload = {
              ...values(),
              extractionId: source.id,
              confirmed: true,
            };
            const post = (body: unknown, key = uuid()) =>
              fetch(endpoint, {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  "Idempotency-Key": key,
                },
                body: JSON.stringify(body),
              });
            assert.equal(
              (await post({ ...payload, confirmed: false })).status,
              400,
            );
            assert.equal(
              (await post({ ...payload, accountId: "A-9999" })).status,
              409,
            );
            assert.equal(
              (await post({ ...payload, extractionId: uuid() })).status,
              409,
            );
            const beforeTime = Date.now();
            const key = uuid();
            const result = await post(payload, key);
            assert.equal(result.status, 201);
            const verification = await result.json();
            assert.ok(
              new Date(verification.verifiedAt).getTime() >= beforeTime - 1000,
            );
            assert.ok(
              new Date(verification.verifiedAt).getTime() >
                new Date("2026-09-04T23:59:59Z").getTime(),
            );
            const replay = await post(payload, key);
            assert.equal(replay.status, 200);
            assert.equal((await replay.json()).id, verification.id);
            assert.equal(
              (
                await post(
                  {
                    ...payload,
                    transactions: payload.transactions.map((row, index) =>
                      index === 0
                        ? { ...row, description: "Changed after confirmation" }
                        : row,
                    ),
                  },
                  key,
                )
              ).status,
              409,
            );
            const workspace = await (
              await fetch(`${base}/api/borrowers/B-2084`)
            ).json();
            assert.equal(workspace.summary.missingStatementMonths, 0);
            assert.equal(
              workspace.evidence.statements.find(
                (row: { id: string }) => row.id === "S-2026-08",
              ).status,
              "verified",
            );
            assert.equal(
              workspace.evidence.transfers.find(
                (row: { id: string }) => row.id === "T-24000",
              ).status,
              "unallocated",
            );
            const current = await createAssessment();
            assert.equal(current.results.daysOverdue, 96);
            assert.equal(current.results.overduePaise, "2400000");
            assert.equal(current.results.axisCheck, "not_configured");
            const august = current.results.observations.find(
              (row: { statementId: string }) => row.statementId === "S-2026-08",
            );
            assert.equal(august.status, "verified");
            assert.equal(august.inflowPaise, "11000000");
            assert.equal(august.outflowPaise, "8500000");
            assert.equal(august.inflowChangePercent, "-8.33");
            assert.ok(current.inputs.evidenceRecordedAt);
            const previous = await (
              await fetch(`${base}/api/cases/C-2084/assessments/${earlier.id}`)
            ).json();
            assert.deepEqual(previous, earlier);
            assert.deepEqual(
              (
                await db.query(
                  "SELECT * FROM credit_risk.repayments ORDER BY id",
                )
              ).rows,
              beforeRepayments,
            );
            assert.equal(
              (
                await (
                  await fetch(`${base}/api/cases/C-2084/evidence-requests`)
                ).json()
              ).requests[0].status,
              "fulfilled",
            );
            await assert.rejects(
              db.query(
                "DELETE FROM credit_risk.statement_verifications WHERE id=$1",
                [verification.id],
              ),
              /append-only/,
            );
            const listed = await (await fetch(endpoint)).json();
            assert.equal(listed.verifications[0].id, verification.id);
            await delay(1);
          },
        );
      } finally {
        await db.close();
      }
    });
  },
);
