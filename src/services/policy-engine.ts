import { createHash } from "node:crypto";

import type {
  AssessmentInputs,
  AssessmentResult,
  CalculationRow,
  LoanCheck,
} from "@src/types/legacy/assessment.types";
import type { Policy } from "@src/types/legacy/borrower.types";
import { observeCashFlow } from "@services/cash-flow-observations";
import { AppError } from "@utils/app-error";

export const DEMO_POLICY_ID = "rbi-commercial-irac-2026-07-01-42-1";
const PASSAGE_HASH =
  "8991d4a8df2e026e71c48adde24cc1826caebe7a9c1d19e6570c7d0d06ca1a41";

const calendarDay = (value: string) => {
  const date = new Date(`${value}T00:00:00Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  )
    throw new AppError(
      422,
      "INVALID_EVIDENCE",
      "A record has an invalid calendar date",
    );
  return date.getTime() / 86400000;
};

const amount = (value: string) => {
  if (!/^\d+$/.test(value))
    throw new AppError(
      422,
      "INVALID_EVIDENCE",
      "A record has an invalid paise amount",
    );
  return BigInt(value);
};

export const isConfiguredOverduePolicy = (
  policy: Policy,
  assessmentDate: string,
) =>
  policy.id === DEMO_POLICY_ID &&
  policy.issuer === "RBI" &&
  policy.configurationStatus === "source_verified" &&
  policy.effectiveFrom === "2026-07-01" &&
  policy.assessmentDate === assessmentDate &&
  policy.contentSha256 === PASSAGE_HASH &&
  createHash("sha256").update(policy.passage).digest("hex") === PASSAGE_HASH &&
  assessmentDate === "2026-09-04";

export const evaluateOverdue = (inputs: AssessmentInputs): AssessmentResult => {
  const { assessmentDate, borrower, evidence, policy } = inputs;
  const asOf = calendarDay(assessmentDate);
  const validPolicy = isConfiguredOverduePolicy(policy, assessmentDate);
  const result: AssessmentResult = {
    engineVersion: "term-loan-overdue-v1",
    status: "not_configured",
    policyVersionId: policy.id,
    assessmentDate,
    thresholdDays: 90,
    comparison: ">",
    overduePaise: "0",
    daysOverdue: 0,
    loans: [],
    axisCheck: "not_configured",
    observations: [],
    limitation:
      "Demo term-loan criterion only; not a complete NPA classification or bank-approved credit decision. Special products and exceptions require separate rules.",
  };
  if (!validPolicy || borrower.assessmentDate !== assessmentDate) return result;
  const ids = evidence.instalments.map((row) => row.id);
  if (
    new Set(ids).size !== ids.length ||
    new Set(evidence.repayments.map((row) => row.id)).size !==
      evidence.repayments.length
  )
    throw new AppError(
      422,
      "INVALID_EVIDENCE",
      "Duplicate repayment or schedule records",
    );
  if (
    evidence.instalments.some(
      (row) => !evidence.loans.some((loan) => loan.id === row.loanId),
    ) ||
    evidence.repayments.some((row) => !ids.includes(row.instalmentId))
  )
    throw new AppError(
      422,
      "INVALID_EVIDENCE",
      "Evidence does not belong to the loan schedule",
    );
  result.loans = evidence.loans.map((loan): LoanCheck => {
    const base: LoanCheck = {
      loanId: loan.id,
      status: "out_of_scope",
      reason:
        "Loan scope is outside the configured ordinary commercial-bank term-loan criterion",
      overduePaise: "0",
      daysOverdue: 0,
      rows: [],
    };
    if (
      loan.product !== "business_term_loan" ||
      loan.scope?.lenderType !== "commercial_bank" ||
      loan.scope.agricultural !== false ||
      loan.scope.restructured !== false ||
      loan.scope.governmentGuaranteed !== false
    )
      return base;
    const schedule = evidence.instalments.filter(
      (row) => row.loanId === loan.id,
    );
    if (!schedule.length)
      throw new AppError(
        422,
        "INCOMPLETE_EVIDENCE",
        "A loan has no repayment schedule",
      );
    base.rows = schedule.map((row): CalculationRow => {
      const due = calendarDay(row.dueOn);
      const repayments = evidence.repayments.filter((repayment) => {
        if (repayment.instalmentId !== row.id) return false;
        const verified = new Date(repayment.verifiedAt);
        if (!Number.isFinite(verified.getTime()))
          throw new AppError(
            422,
            "INVALID_EVIDENCE",
            "A repayment verification date is invalid",
          );
        return (
          calendarDay(repayment.postedOn) <= asOf &&
          calendarDay(verified.toISOString().slice(0, 10)) <= asOf
        );
      });
      const scheduled = amount(row.principalPaise) + amount(row.interestPaise);
      const paid = repayments.reduce(
        (sum, repayment) => sum + amount(repayment.amountPaise),
        0n,
      );
      if (paid > scheduled || scheduled === 0n)
        throw new AppError(
          422,
          "INVALID_EVIDENCE",
          "Repayment allocation exceeds the scheduled amount or the schedule is empty",
        );
      const remaining = scheduled - paid;
      return {
        instalmentId: row.id,
        loanId: loan.id,
        dueOn: row.dueOn,
        scheduledPaise: String(scheduled),
        paidPaise: String(paid),
        remainingPaise: String(remaining),
        daysOverdue: remaining > 0n ? Math.max(asOf - due, 0) : 0,
        repaymentIds: repayments.map((r) => r.id),
        evidenceRefs: [row.sourceRef, ...repayments.map((r) => r.sourceRef)],
      };
    });
    const overdue = base.rows.filter(
      (row) => row.remainingPaise !== "0" && row.dueOn <= assessmentDate,
    );
    base.overduePaise = String(
      overdue.reduce((sum, row) => sum + BigInt(row.remainingPaise), 0n),
    );
    base.daysOverdue = Math.max(0, ...overdue.map((row) => row.daysOverdue));
    base.status = base.daysOverdue > 90 ? "criterion_met" : "criterion_not_met";
    base.reason =
      base.status === "criterion_met"
        ? "Verified unpaid principal or interest exceeds 90 elapsed calendar days"
        : "No verified unpaid instalment exceeds 90 elapsed calendar days";
    return base;
  });
  result.status = result.loans.some((loan) => loan.status === "criterion_met")
    ? "criterion_met"
    : result.loans.some((loan) => loan.status === "out_of_scope") ||
        !result.loans.length
      ? "out_of_scope"
      : "criterion_not_met";
  result.overduePaise = String(
    result.loans.reduce((sum, loan) => sum + BigInt(loan.overduePaise), 0n),
  );
  result.daysOverdue = Math.max(
    0,
    ...result.loans.map((loan) => loan.daysOverdue),
  );
  result.observations = observeCashFlow(inputs);
  return result;
};
