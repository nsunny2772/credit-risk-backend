import type { EntityManager, QueryRunner } from "typeorm";
import type { QueryResultRow } from "pg";

import type {
  Identity,
  OrganizationRole,
  TenantContext,
} from "@models/underwriting.model";
import type { createDatabase } from "@connection/database";

export interface DatabaseQueryResult<Row> {
  rows: Row[];
  rowCount: number | null;
}
export interface DatabaseSession {
  configured: boolean;
  manager?: EntityManager;
  check: () => Promise<boolean>;
  query: <Row extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
  ) => Promise<DatabaseQueryResult<Row>>;
}
export interface RunnerQueryInput {
  runner: QueryRunner;
  text: string;
  params?: unknown[];
}
export interface DataSourceInput {
  connectionString: string;
}
export type Database = ReturnType<typeof createDatabase>;
export type HealthDatabase = Pick<Database, "configured" | "check">;

export interface TenantSessionInput<T> {
  identity: Identity;
  organizationId: string;
  run: (db: DatabaseSession) => Promise<T>;
}
export interface TenantAuthorizationInput<T> {
  identity: Identity;
  organizationId: string;
  allowed: readonly OrganizationRole[];
  run: (db: DatabaseSession, context: TenantContext) => Promise<T>;
}
