import { fileURLToPath } from "node:url";

import { config } from "dotenv";
import * as yup from "yup";

config({
  path: fileURLToPath(new URL("../../.env", import.meta.url)),
  quiet: true,
});
const schema = yup.object({
  REDIS_URL: yup.string().trim().default(""),
  AWS_REGION: yup.string().trim().default(""),
  S3_BUCKET_NAME: yup.string().trim().default(""),
  INVESTIGATIONS_ENABLED: yup.boolean().default(false),
  EVIDENCE_ENABLED: yup.boolean().default(false),
  HOST: yup.string().default("127.0.0.1"),
  PORT: yup.number().integer().min(1).max(65535).default(3001),
  NODE_ENV: yup
    .string()
    .oneOf(["development", "test", "production"])
    .default("development"),
  ALLOWED_ORIGIN: yup.string().url().default("http://127.0.0.1:5173"),
  RATE_LIMIT_WINDOW_MS: yup
    .number()
    .integer()
    .min(1000)
    .max(2147483647)
    .default(900000),
  RATE_LIMIT_MAX: yup.number().integer().min(1).default(100),
  TRUST_PROXY_HOPS: yup.number().integer().min(0).max(10).default(0),
  LOG_LEVEL: yup.string().oneOf(["error", "warn", "info", "debug", "silent"]),
});

export const loadConfig = (env: NodeJS.ProcessEnv = process.env) => {
  let settings: yup.InferType<typeof schema>;
  try {
    settings = schema.validateSync(env, {
      abortEarly: false,
      stripUnknown: true,
    });
  } catch {
    throw new Error("Invalid environment configuration");
  }
  const databaseUrl = (env.DATABASE_URL ?? "")
    .trim()
    .replace(/^(['"])(.*)\1$/, "$2");
  return {
    redisUrl: settings.REDIS_URL,
    awsRegion: settings.AWS_REGION,
    s3BucketName: settings.S3_BUCKET_NAME,
    evidenceEnabled: settings.EVIDENCE_ENABLED,
    investigationsEnabled: settings.INVESTIGATIONS_ENABLED,
    grokApiKey: (env.XAI_API_KEY ?? "").trim(),
    grokModel: (env.XAI_MODEL ?? "").trim(),
    host: settings.HOST,
    port: settings.PORT,
    databaseUrl,
    allowedOrigin: settings.ALLOWED_ORIGIN,
    rateLimitWindowMs: settings.RATE_LIMIT_WINDOW_MS,
    rateLimitMax: settings.RATE_LIMIT_MAX,
    trustProxyHops: settings.TRUST_PROXY_HOPS,
    logLevel:
      settings.LOG_LEVEL ?? (settings.NODE_ENV === "test" ? "silent" : "info"),
  };
};

export type Config = ReturnType<typeof loadConfig>;
