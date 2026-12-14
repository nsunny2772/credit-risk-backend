import assert from "node:assert/strict";

import { observeCashFlow } from "@services/cash-flow-observations";
import { inputs } from "@tests/fixtures/assessment";

describe("cash-flow observations", () => {
  it("compares adjacent verified months and keeps missing cash flow unknown", () => {
    const data = inputs();
    data.evidence.accounts = [
      { id: "A-1", label: "Operating", maskedNumber: "1842", currency: "INR" },
    ];
    data.evidence.statements = [
      {
        id: "S-6",
        accountId: "A-1",
        period: "2026-06-01",
        status: "verified",
        verifiedAt: "2026-07-02T12:00:00Z",
        sourceRef: "source/S-6",
      },
      {
        id: "S-7",
        accountId: "A-1",
        period: "2026-07-01",
        status: "verified",
        verifiedAt: "2026-08-02T12:00:00Z",
        sourceRef: "source/S-7",
      },
      {
        id: "S-8",
        accountId: "A-1",
        period: "2026-08-01",
        status: "missing",
        verifiedAt: null,
        sourceRef: null,
      },
    ];
    data.evidence.transactions = [
      {
        id: "TX-6",
        statementId: "S-6",
        bookedOn: "2026-06-10",
        amountPaise: "15000000",
        description: "Receipts",
        sourceRef: "source/S-6/1/1",
      },
      {
        id: "TX-7",
        statementId: "S-7",
        bookedOn: "2026-07-10",
        amountPaise: "12000000",
        description: "Receipts",
        sourceRef: "source/S-7/1/1",
      },
    ];
    const result = observeCashFlow(data);
    assert.equal(result[1]!.inflowChangePercent, "-20");
    assert.equal(result[2]!.inflowPaise, null);
    assert.equal(result[2]!.inflowChangePercent, null);
    assert.ok(result[1]!.evidenceRefs.includes("source/S-7/1/1"));
  });
});
