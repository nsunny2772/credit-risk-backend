import type {
  AssessmentInputs,
  CashFlowObservation,
} from "@src/types/legacy/assessment.types";

export const observeCashFlow = ({
  assessmentDate,
  evidenceRecordedAt,
  evidence,
}: AssessmentInputs): CashFlowObservation[] => {
  const cutoff = new Date(
    evidenceRecordedAt ?? `${assessmentDate}T23:59:59.999Z`,
  ).getTime();
  const previous = new Map<string, { period: string; inflow: bigint }>();
  return [...evidence.statements]
    .filter(
      (statement) =>
        statement.period < `${assessmentDate.slice(0, 7)}-01` &&
        evidence.accounts.some((account) => account.id === statement.accountId),
    )
    .sort(
      (a, b) => a.period.localeCompare(b.period) || a.id.localeCompare(b.id),
    )
    .map((statement) => {
      const verified =
        statement.status === "verified" &&
        Boolean(statement.verifiedAt) &&
        Number.isFinite(cutoff) &&
        new Date(statement.verifiedAt!).getTime() <= cutoff;
      const base: CashFlowObservation = {
        statementId: statement.id,
        accountId: statement.accountId,
        period: statement.period,
        status: verified
          ? "verified"
          : statement.status === "missing"
            ? "missing"
            : "pending_verification",
        inflowPaise: null,
        outflowPaise: null,
        inflowChangePercent: null,
        evidenceRefs: [
          statement.sourceRef ?? `statement-period:${statement.id}`,
        ],
      };
      if (!verified) {
        previous.delete(statement.accountId);
        return base;
      }
      const transactions = evidence.transactions.filter(
        (row) => row.statementId === statement.id,
      );
      const inflow = transactions.reduce(
        (sum, row) =>
          BigInt(row.amountPaise) > 0n ? sum + BigInt(row.amountPaise) : sum,
        0n,
      );
      const outflow = transactions.reduce(
        (sum, row) =>
          BigInt(row.amountPaise) < 0n ? sum - BigInt(row.amountPaise) : sum,
        0n,
      );
      base.inflowPaise = String(inflow);
      base.outflowPaise = String(outflow);
      base.evidenceRefs.push(...transactions.map((row) => row.sourceRef));
      const prior = previous.get(statement.accountId);
      if (prior && prior.inflow > 0n) {
        const next = new Date(`${prior.period}T00:00:00Z`);
        next.setUTCMonth(next.getUTCMonth() + 1);
        if (next.toISOString().slice(0, 10) === statement.period)
          base.inflowChangePercent = String(
            Number(((inflow - prior.inflow) * 10000n) / prior.inflow) / 100,
          );
      }
      previous.set(statement.accountId, { period: statement.period, inflow });
      return base;
    });
};
