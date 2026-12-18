import { v4 as uuid } from "uuid";

import type { DatabaseSession } from "@connection/database";
import type {
  AgentAttempt,
  AgentName,
  InvestigationRun,
  StoredInvestigation,
} from "@src/validations/legacy/investigation.schema";
import createBorrowerRepository, {
  type AppDatabase,
} from "@repositories/borrower.repository";
import { AppError } from "@utils/app-error";

export const agentNames: AgentName[] = ["repayment", "cash_flow"];
export const newAttempt = (agent: AgentName, model: string): AgentAttempt => ({
  id: uuid(),
  agent,
  model,
  status: "queued",
  startedAt: null,
  completedAt: null,
  findings: [],
  error: null,
  toolCalls: 0,
});

const createInvestigationRepository = (database: AppDatabase) => {
  const session = (): DatabaseSession => {
    if (!database.configured || !database.query)
      throw new AppError(
        503,
        "DATABASE_UNAVAILABLE",
        "Investigation data unavailable",
      );
    return { configured: true, query: database.query, check: database.check };
  };
  const transaction = <T>(work: (db: DatabaseSession) => Promise<T>) => {
    session();
    if (!database.transaction)
      throw new AppError(
        503,
        "DATABASE_UNAVAILABLE",
        "Investigation transactions unavailable",
      );
    return database.transaction(work);
  };
  const authorize = async (caseId: string) => {
    if (caseId !== "C-2084") return false;
    const workspace = await createBorrowerRepository(session()).workspace(
      caseId,
      true,
    );
    return Boolean(
      workspace?.borrower.synthetic && workspace.reviewCase.status === "open",
    );
  };
  const save = async (
    db: DatabaseSession,
    state: StoredInvestigation,
    event: unknown,
  ) => {
    await db.query(
      "UPDATE credit_risk.investigation_runs SET state=$2 WHERE id=$1",
      [state.run.id, JSON.stringify(state)],
    );
    await db.query(
      "INSERT INTO credit_risk.investigation_events(run_id,event) VALUES($1,$2)",
      [state.run.id, JSON.stringify({ state, detail: event })],
    );
  };
  const create = (caseId: string, requestKey: string, model: string) =>
    transaction(async (db) => {
      await db.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
        `investigation:${caseId}`,
      ]);
      const existing = await db.query<{ state: StoredInvestigation }>(
        "SELECT state FROM credit_risk.investigation_runs WHERE case_id=$1 AND request_key=$2",
        [caseId, requestKey],
      );
      if (existing.rows[0])
        return { run: existing.rows[0].state.run, replayed: true };
      const active = await db.query(
        "SELECT id FROM credit_risk.investigation_runs WHERE case_id=$1 AND state->'run'->>'completedAt' IS NULL",
        [caseId],
      );
      if (active.rows.length)
        throw new AppError(
          409,
          "RUN_ACTIVE",
          "A case investigation is already active",
        );
      const workspace = await createBorrowerRepository(db).workspace(
        caseId,
        true,
      );
      if (
        !workspace ||
        caseId !== "C-2084" ||
        !workspace.borrower.synthetic ||
        workspace.reviewCase.status !== "open"
      )
        throw new AppError(403, "CASE_ACCESS_DENIED", "Case access denied");
      const run: InvestigationRun = {
        id: uuid(),
        caseId,
        createdAt: new Date().toISOString(),
        completedAt: null,
        inputs: { borrower: workspace.borrower, evidence: workspace.evidence },
        agents: {
          repayment: newAttempt("repayment", model),
          cash_flow: newAttempt("cash_flow", model),
        },
        followUp: null,
      };
      const state: StoredInvestigation = { run, retries: {} };
      await db.query(
        "INSERT INTO credit_risk.investigation_runs(id,case_id,request_key,state) VALUES($1,$2,$3,$4)",
        [run.id, caseId, requestKey, JSON.stringify(state)],
      );
      await save(db, state, { type: "created" });
      return { run, replayed: false };
    });
  const change = (
    caseId: string,
    runId: string,
    update: (state: StoredInvestigation) => unknown,
  ) =>
    transaction(async (db) => {
      const found = await db.query<{ state: StoredInvestigation }>(
        "SELECT state FROM credit_risk.investigation_runs WHERE case_id=$1 AND id=$2 FOR UPDATE",
        [caseId, runId],
      );
      const state = found.rows[0]?.state;
      if (!state)
        throw new AppError(404, "NOT_FOUND", "Investigation not found");
      const event = update(state);
      if (event !== undefined) await save(db, state, event);
      return state.run;
    });
  const find = (caseId: string, runId: string) =>
    change(caseId, runId, (state) => {
      let changed = false;
      for (const name of agentNames) {
        const attempt = state.run.agents[name];
        if (
          ["queued", "running"].includes(attempt.status) &&
          Date.now() - Date.parse(attempt.startedAt ?? state.run.createdAt) >
            180000
        ) {
          attempt.status = "failed";
          attempt.completedAt = new Date().toISOString();
          attempt.error = {
            code: "INTERRUPTED",
            message:
              "Investigation interrupted or timed out. Retry this agent.",
            retryable: true,
          };
          changed = true;
        }
      }
      if (
        changed &&
        agentNames.every((name) =>
          ["completed", "failed"].includes(state.run.agents[name].status),
        )
      )
        state.run.completedAt = new Date().toISOString();
      return changed ? { type: "interrupted" } : undefined;
    });
  const latest = async (caseId: string) => {
    const result = await session().query<{ id: string }>(
      "SELECT id::text FROM credit_risk.investigation_runs WHERE case_id=$1 ORDER BY created_at DESC,id DESC LIMIT 1",
      [caseId],
    );
    return result.rows[0] ? find(caseId, result.rows[0].id) : null;
  };
  return { authorize, create, change, find, latest };
};

export type InvestigationRepository = ReturnType<
  typeof createInvestigationRepository
>;
export default createInvestigationRepository;
