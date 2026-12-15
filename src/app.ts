import express from "express";

import createDocumentEventsService from "@services/documentService/documentEvents.service";
import createJobProducer from "@src/queues/background.queue";
import type { AppDatabase } from "@repositories/borrower.repository";
import { createRoutes } from "@routes";
import { errorHandler } from "@middlewares/error-handler";
import { loadConfig, type Config } from "@config";
import { registerSecurity } from "@middlewares/security";
import { createRequestLogger } from "@middlewares/request-logger";
import { createLogger } from "@utils/logger";

export const createApp = ({
  database,
  config = loadConfig(),
}: {
  database: AppDatabase;
  config?: Config;
}) => {
  const app = express();
  const logger = createLogger(config.logLevel);
  app.disable("x-powered-by");
  app.use(createRequestLogger(logger));
  registerSecurity(app, config);
  app.use(express.json({ limit: "64kb" }));
  const producer = createJobProducer({ config });
  const events = createDocumentEventsService({ config, logger });
  app.locals.closeBackgroundJobs = producer.close;
  app.locals.closeDocumentEvents = events.close;
  app.use(createRoutes({ database, config, producer, events }));
  app.use((_request, response) =>
    response.status(404).json({
      error: { code: "NOT_FOUND", message: "Route not found" },
      requestId: response.locals.requestId,
    }),
  );
  app.use(errorHandler);
  return app;
};
