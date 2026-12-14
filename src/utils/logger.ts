import { fileURLToPath } from "node:url";

import winston from "winston";

import {
  LOCAL_LOG_MAX_BYTES,
  LOCAL_LOG_MAX_FILES,
} from "@constants/logger.constants";
import redactLog from "@utils/redact-log";
import { requestContext } from "@utils/request-context";
import { LogLevel } from "@src/types/logger.types";

let localFileTransport: winston.transports.FileTransportInstance | undefined;

export const createLogger = (level: string) => {
  const transports: winston.transport[] = [new winston.transports.Console()];
  if (
    (process.env.NODE_ENV ?? "development") === "development" &&
    level !== LogLevel.SILENT
  ) {
    const fileName = process.argv.some((argument) =>
      argument.includes("workerService/"),
    )
      ? "worker.log"
      : "api.log";
    localFileTransport ??= new winston.transports.File({
      filename: fileURLToPath(
        new URL(`../../logs/${fileName}`, import.meta.url),
      ),
      maxsize: LOCAL_LOG_MAX_BYTES,
      maxFiles: LOCAL_LOG_MAX_FILES,
      tailable: true,
    });
    transports.push(localFileTransport);
  }
  const logger = winston.createLogger({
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
    transports,
  });
  return logger;
};
