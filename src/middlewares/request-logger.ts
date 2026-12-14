import { v4 as uuid } from "uuid";
import type { RequestHandler } from "express";
import type { Logger } from "winston";

import { requestContext } from "@utils/request-context";

export const createRequestLogger =
  (logger: Logger): RequestHandler =>
  (request, response, next) => {
    const requestId = uuid();
    const started = performance.now();
    response.locals.requestId = requestId;
    response.setHeader("X-Request-Id", requestId);
    response.once("finish", () => {
      if (request.path.startsWith("/health") && response.statusCode < 400)
        return;
      logger.log(
        response.statusCode >= 500
          ? "error"
          : response.statusCode >= 400
            ? "warn"
            : "info",
        "HTTP request completed",
        {
          requestId,
          method: request.method,
          path:
            typeof request.route?.path === "string"
              ? request.route.path
              : "[unmatched]",
          status: response.statusCode,
          durationMs: Math.round(performance.now() - started),
        },
      );
    });
    requestContext.run({ requestId }, next);
  };
