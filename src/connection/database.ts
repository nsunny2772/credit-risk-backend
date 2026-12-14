import type { QueryResultRow } from "pg";

import { createDataSource } from "@connection/data-source";
import type {
  DatabaseQueryResult,
  DatabaseSession,
  RunnerQueryInput,
} from "@src/types/database.types";

export type {
  DatabaseSession,
  Database,
  HealthDatabase,
} from "@src/types/database.types";

export const createDatabase = (connectionString: string) => {
  const configured = Boolean(connectionString);
  const source = configured
    ? createDataSource({ connectionString })
    : undefined;
  let initialization: Promise<unknown> | undefined;
  let closed = false;
  const initialize = async () => {
    if (!source || closed)
      throw new Error("Database is not configured or is closed");
    if (!source.isInitialized) {
      initialization ??= source.initialize().finally(() => {
        initialization = undefined;
      });
      await initialization;
    }
    return source;
  };
  const runQuery = async <Row extends QueryResultRow = QueryResultRow>({
    runner,
    text,
    params,
  }: RunnerQueryInput): Promise<DatabaseQueryResult<Row>> => {
    const result = await runner.query(text, params, true);
    return { rows: result.records as Row[], rowCount: result.affected ?? null };
  };
  const query = async <Row extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
  ) => {
    const dataSource = await initialize();
    const runner = dataSource.createQueryRunner();
    try {
      const result = await runQuery<Row>({ runner, text, params });
      return result;
    } finally {
      await runner.release();
    }
  };
  const check = async () => {
    if (!configured) return false;
    await query("SELECT 1");
    return true;
  };
  const close = async () => {
    closed = true;
    try {
      await initialization;
    } finally {
      if (source?.isInitialized) await source.destroy();
    }
  };
  const transaction = async <T>(
    run: (session: DatabaseSession) => Promise<T>,
  ) => {
    const dataSource = await initialize();
    const runner = dataSource.createQueryRunner();
    try {
      await runner.connect();
      await runner.startTransaction();
      const sessionQuery: DatabaseSession["query"] = async <
        Row extends QueryResultRow = QueryResultRow,
      >(
        text: string,
        params?: unknown[],
      ) => {
        const result = await runQuery<Row>({ runner, text, params });
        return result;
      };
      const sessionCheck = async () => {
        await runQuery({ runner, text: "SELECT 1" });
        return true;
      };
      const result = await run({
        configured: true,
        manager: runner.manager,
        query: sessionQuery,
        check: sessionCheck,
      });
      await runner.commitTransaction();
      return result;
    } catch (error) {
      if (runner.isTransactionActive) await runner.rollbackTransaction();
      throw error;
    } finally {
      await runner.release();
    }
  };
  return { configured, query, check, close, transaction };
};
