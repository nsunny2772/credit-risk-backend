import { fileURLToPath } from "node:url";

import "reflect-metadata";
import { DataSource } from "typeorm";

import { PolicyDocument } from "@models/policy-document.model";
import { PolicyProcessingRun } from "@models/policy-processing-run.model";

import type { DataSourceInput } from "@src/types/database.types";

export const createDataSource = ({ connectionString }: DataSourceInput) =>
  new DataSource({
    type: "postgres",
    url: connectionString,
    entities: [PolicyDocument, PolicyProcessingRun],
    synchronize: false,
    dropSchema: false,
    migrationsRun: false,
    migrations: [
      fileURLToPath(
        new URL("../migrations/generated/*{.ts,.js}", import.meta.url),
      ),
    ],
    migrationsTableName: "credit_risk_typeorm_migrations",
    migrationsTransactionMode: "all",
    logging: false,
    poolSize: 10,
    connectTimeoutMS: 10000,
    parseInt8: false,
    invalidWhereValuesBehavior: { null: "throw", undefined: "throw" },
    extra: { idleTimeoutMillis: 30000, query_timeout: 10000 },
    poolErrorHandler: () =>
      console.error("Unexpected idle database connection error"),
  });
