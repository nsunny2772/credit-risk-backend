import { rateLimit } from "express-rate-limit";

import type { Config } from "@config";

const createCostLimit = (config: Config) =>
  rateLimit({
    windowMs: config.rateLimitWindowMs,
    limit: Math.min(config.rateLimitMax, 10),
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (_request, response) =>
      response.status(429).json({
        requestId: response.locals.requestId,
        error: {
          code: "PROCESSING_RATE_LIMITED",
          message: "Too many processing requests. Please try again later.",
        },
      }),
  });
export default createCostLimit;
