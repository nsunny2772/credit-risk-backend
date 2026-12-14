import { appendFile } from "node:fs/promises";

import { createDataSource } from "@connection/data-source";

const connectionString = process.env.UNDERWRITING_SETUP_DATABASE_URL;
if (!connectionString || !process.env.GITHUB_ENV)
  throw new Error(
    "This helper requires an explicit local CI database and GitHub environment file",
  );
const address = new URL(connectionString);
if (
  !["127.0.0.1", "localhost"].includes(address.hostname) ||
  address.pathname !== "/underwriting_test_ci"
)
  throw new Error("Refusing to prepare a non-CI database");
const client = createDataSource({ connectionString });
await client.initialize();
try {
  await client.query(
    "CREATE ROLE credit_risk_app NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE",
  );
  await client.runMigrations({ transaction: "all" });
  for (const role of ["underwriting_ci_runtime", "underwriting_ci_fixture"]) {
    await client.query(
      `CREATE ROLE ${role} LOGIN PASSWORD 'synthetic-ci-only' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE`,
    );
    await client.query(
      `GRANT USAGE ON SCHEMA underwriting TO ${role}; GRANT SELECT ON ALL TABLES IN SCHEMA underwriting TO ${role}`,
    );
  }
  await client.query(
    "GRANT INSERT ON underwriting.organizations,underwriting.memberships,underwriting.applications,underwriting.audit_events,underwriting.documents,underwriting.policy_versions,underwriting.document_processing TO underwriting_ci_runtime",
  );
  await client.query(
    "GRANT INSERT ON ALL TABLES IN SCHEMA underwriting TO underwriting_ci_fixture",
  );
  await client.query(
    "GRANT UPDATE (status,stored_at) ON underwriting.documents TO underwriting_ci_runtime",
  );
  await client.query(
    "GRANT UPDATE (status,attempt,attempt_token,error_category,updated_at) ON underwriting.document_processing TO underwriting_ci_runtime",
  );
  await client.query("GRANT credit_risk_app TO underwriting_ci_runtime");
  const runtime = new URL(connectionString);
  runtime.username = "underwriting_ci_runtime";
  runtime.password = "synthetic-ci-only";
  const fixture = new URL(connectionString);
  fixture.username = "underwriting_ci_fixture";
  fixture.password = "synthetic-ci-only";
  await appendFile(
    process.env.GITHUB_ENV,
    `UNDERWRITING_TEST_DATABASE_URL=${runtime}\nUNDERWRITING_TEST_OWNER_DATABASE_URL=${fixture}\n`,
  );
  console.log(
    "Prepared isolated PostgreSQL/pgvector CI fixtures with non-bypass roles",
  );
} finally {
  await client.destroy();
}
