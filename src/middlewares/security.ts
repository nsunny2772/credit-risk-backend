import type { Express } from "express";
import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import { rateLimit } from "express-rate-limit";

import type { Config } from "@config";

export const registerSecurity = (app: Express, config: Config) => {
  app.set("trust proxy", config.trustProxyHops || false);
  const httpsHeaders = helmet();
  const httpHeaders = helmet({
    strictTransportSecurity: false,
    contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } },
  });
  app.use((request, response, next) =>
    (request.secure ? httpsHeaders : httpHeaders)(request, response, next),
  );
  app.use(
    cors({
      origin: [config.allowedOrigin],
      methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization", "Idempotency-Key"],
      exposedHeaders: ["X-Request-Id"],
      maxAge: 600,
    }),
  );
  app.use(
    compression({
      filter: (request, response) =>
        !request.path.endsWith("/events") &&
        compression.filter(request, response),
    }),
  );
  app.use(
    "/api",
    rateLimit({
      windowMs: config.rateLimitWindowMs,
      limit: config.rateLimitMax,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      handler: (_request, response) =>
        response.status(429).json({
          error: {
            code: "RATE_LIMITED",
            message: "Too many requests. Please try again later.",
          },
          requestId: response.locals.requestId,
        }),
    }),
  );
};
