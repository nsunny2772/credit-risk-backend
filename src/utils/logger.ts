import winston from "winston";

import redactLog from "@utils/redact-log";
import { requestContext } from "@utils/request-context";
import { LogLevel } from "@src/types/logger.types";

export const createLogger = (level: string) =>
  winston.createLogger({
    level: level === LogLevel.SILENT ? LogLevel.INFO : level,
    silent: level === LogLevel.SILENT,
    format: winston.format.combine(
      winston.format((info) => {
        const context = requestContext.getStore();
        if (context) info.requestId = context.requestId;
        const safe = redactLog({ value: info }) as Record<string, unknown>;
        for (const key of Object.keys(info)) info[key] = safe[key];
        return info;
      })(),
      winston.format.timestamp(),
      winston.format.json(),
    ),
    defaultMeta: { service: "credit-risk-api" },
    transports: [new winston.transports.Console()],
  });
