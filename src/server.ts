import { API_SHUTDOWN_TIMEOUT_MS } from "@constants/runtime.constants";
import { createApp } from "@src/app";
import { loadConfig } from "@config";
import { createDatabase } from "@connection/database";
import { createLogger } from "@utils/logger";

const config = loadConfig();
const logger = createLogger(config.logLevel);
const database = createDatabase(config.databaseUrl);
const app = createApp({ database, config });
const server = app.listen(config.port, config.host, () =>
  logger.info(`Application listening at http://${config.host}:${config.port}`),
);
let stopping = false;
const shutdown = async () => {
  if (stopping) return;
  stopping = true;
  const timeout = setTimeout(() => process.exit(1), API_SHUTDOWN_TIMEOUT_MS);
  timeout.unref();
  try {
    await app.locals.closeDocumentEvents?.();
  } catch {
    process.exitCode = 1;
  }
  server.close(async () => {
    try {
      await app.locals.closeBackgroundJobs();
      await database.close();
    } catch {
      process.exitCode = 1;
    } finally {
      clearTimeout(timeout);
    }
  });
};
server.on("error", async () => {
  logger.error("API failed to start");
  await app.locals.closeDocumentEvents?.();
  await app.locals.closeBackgroundJobs();
  await database.close();
  process.exitCode = 1;
});
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
