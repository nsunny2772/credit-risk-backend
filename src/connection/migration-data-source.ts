import { fileURLToPath } from "node:url";

import { config } from "dotenv";

import { createDataSource } from "@connection/data-source";

config({
  path: fileURLToPath(new URL("../../.env", import.meta.url)),
  quiet: true,
});

const connectionString = process.env.DATABASE_URL_UNPOOLED;

if (!connectionString) throw new Error("DATABASE_URL_UNPOOLED is required");

const migrationDataSource = createDataSource({ connectionString });

export default migrationDataSource;
