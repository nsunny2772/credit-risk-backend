import assert from "node:assert/strict";

import { evaluateOverdue } from "@services/policy-engine";
import { inputs } from "@tests/fixtures/assessment";

describe("term-loan overdue criterion", () => {
  for (const days of [0, 89, 90, 91, 96])
    it(`evaluates ${days} days using strictly more than 90`, () => {
      assert.equal(
        evaluateOverdue(inputs(days)).status,
        days > 90 ? "criterion_met" : "criterion_not_met",
      );
    });
  it("keeps unallocated transfers separate from verified repayments", () => {
    const data = inputs();
    data.evidence.transfers.push({
      id: "T-1",
      accountId: "A-1",
      amountPaise: "2400000",
      receivedOn: "2026-08-28",
      reference: "SYN",
      status: "unallocated",
      sourceRef: "synthetic:transfer/T-1",
    });
    assert.equal(evaluateOverdue(data).overduePaise, "2400000");
  });
  it("subtracts verified partial and full allocations", () => {
    const data = inputs();
    data.evidence.repayments.push({
      id: "R-1",
      instalmentId: "I-1",
      amountPaise: "1000000",
      postedOn: "2026-08-28",
      verifiedAt: "2026-08-28T12:00:00Z",
      sourceRef: "synthetic:ledger/R-1",
    });
    assert.equal(evaluateOverdue(data).overduePaise, "1400000");
    data.evidence.repayments[0]!.amountPaise = "2400000";
    assert.equal(evaluateOverdue(data).status, "criterion_not_met");
  });
  it("excludes repayment evidence verified after the assessment date", () => {
    const data = inputs();
    data.evidence.repayments.push({
      id: "R-1",
      instalmentId: "I-1",
      amountPaise: "2400000",
      postedOn: "2026-08-28",
      verifiedAt: "2026-09-05T00:00:00Z",
      sourceRef: "synthetic:ledger/R-1",
    });
    assert.equal(evaluateOverdue(data).overduePaise, "2400000");
  });
  it("excludes future instalments from overdue amounts", () => {
    assert.equal(evaluateOverdue(inputs(-10)).overduePaise, "0");
  });
  it("refuses unknown policy versions and modified source passages", () => {
    const data = inputs();
    data.policy.passage = "modified";
    assert.equal(evaluateOverdue(data).status, "not_configured");
  });
  it("does not generalize the archived version to other assessment dates", () => {
    const data = inputs();
    data.assessmentDate = "2026-10-01";
    assert.equal(evaluateOverdue(data).status, "not_configured");
  });
  it("rejects excluded scope and incomplete or duplicate evidence", () => {
    const data = inputs();
    data.evidence.loans[0]!.scope.agricultural = true;
    assert.equal(evaluateOverdue(data).status, "out_of_scope");
    data.evidence.loans[0]!.scope.agricultural = false;
    data.evidence.instalments.push(data.evidence.instalments[0]!);
    assert.throws(() => evaluateOverdue(data));
    data.evidence.instalments = [];
    assert.throws(() => evaluateOverdue(data));
  });
  it("rejects invalid dates and negative amounts", () => {
    const data = inputs();
    data.evidence.instalments[0]!.dueOn = "2026-02-30";
    assert.throws(() => evaluateOverdue(data));
    data.evidence.instalments[0]!.dueOn = "2026-05-31";
    data.evidence.instalments[0]!.principalPaise = "-1";
    assert.throws(() => evaluateOverdue(data));
  });
});
