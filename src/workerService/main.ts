import express from "express";

import { createWorkerHealthRoutes } from "@routes/worker-health.routes";
import { WORKER_SHUTDOWN_TIMEOUT_MS } from "@constants/runtime.constants";
import { loadConfig } from "@config";
import { createDatabase } from "@connection/database";
import createS3Storage from "@services/s3-storage.service";
import createWorkerService from "@src/workerService/worker.service";
import { createLogger } from "@utils/logger";

const config = loadConfig();
const logger = createLogger(config.logLevel);
const database = createDatabase(config.databaseUrl);
const storage = createS3Storage({ config });
const app = express();
app.disable("x-powered-by");
const worker = createWorkerService({ config, database, storage, logger });
app.use("/health", createWorkerHealthRoutes({ worker }));
const server = app.listen(config.workerHealthPort, config.host);
let stopping = false;
const shutdown = async () => {
  if (stopping) return;
  stopping = true;
  const timeout = setTimeout(() => process.exit(1), WORKER_SHUTDOWN_TIMEOUT_MS);
  timeout.unref();
  server.close();
  try {
    await worker.close();
  } catch {
    process.exitCode = 1;
  } finally {
    await database.close();
    clearTimeout(timeout);
  }
};
server.on("error", () => {
  logger.error("background_worker", {
    operation: "health_server",
    status: "failed",
  });
  process.exitCode = 1;
  void shutdown();
});
process.on("SIGTERM", () => {
  void shutdown();
});
process.on("SIGINT", () => {
  void shutdown();
});
try {
  await worker.start();
  logger.info("background_worker", { operation: "start", status: "ready" });
} catch {
  logger.error("background_worker", { operation: "start", status: "failed" });
  process.exitCode = 1;
  await shutdown();
}
