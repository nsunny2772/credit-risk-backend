import { fileURLToPath } from "node:url";

import { config } from "dotenv";
import * as yup from "yup";

config({
  path: fileURLToPath(new URL("../../.env", import.meta.url)),
  quiet: true,
});
const schema = yup.object({
  POLICY_METADATA_LLM_ENABLED: yup.boolean().default(false),
  POLICY_METADATA_CONFIDENCE: yup.number().min(0.5).max(1).default(0.95),
  POLICY_METADATA_MAX_PAGES: yup.number().integer().min(1).max(20).default(5),
  POLICY_METADATA_MAX_CHARACTERS: yup
    .number()
    .integer()
    .min(1000)
    .max(50000)
    .default(20000),
  POLICY_APPROVAL_MODE: yup
    .string()
    .oneOf(["independent", "shared_operator"])
    .optional(),
  LOCAL_WORKSPACE_ENABLED: yup.boolean().default(false),
  BEDROCK_ACCESS_KEY_ID: yup.string().trim().default(""),
  BEDROCK_SECRET_ACCESS_KEY: yup.string().trim().default(""),
  BEDROCK_SESSION_TOKEN: yup.string().trim().default(""),
  POLICY_EMBEDDING_ENABLED: yup.boolean().default(false),
  POLICY_EMBEDDING_PROVIDER: yup
    .string()
    .oneOf(["", "cohere", "bedrock"])
    .default(""),
  POLICY_EMBEDDING_MODEL: yup.string().trim().max(200).default(""),
  POLICY_EMBEDDING_VERSION: yup.string().trim().max(200).default(""),
  POLICY_EMBEDDING_DIMENSIONS: yup
    .number()
    .integer()
    .min(1)
    .max(4096)
    .default(1024),
  POLICY_EMBEDDING_BATCH_SIZE: yup.number().integer().min(1).max(32).default(8),
  POLICY_EMBEDDING_MAX_CHUNKS: yup
    .number()
    .integer()
    .min(1)
    .max(10000)
    .default(2000),
  POLICY_EMBEDDING_BATCH_DELAY_MS: yup
    .number()
    .integer()
    .min(100)
    .max(60000)
    .default(1000),
  CHUNK_TARGET_TOKENS: yup.number().integer().min(32).max(4000).default(500),
  CHUNK_MAX_TOKENS: yup.number().integer().min(64).max(8000).default(800),
  CHUNK_OVERLAP_TOKENS: yup.number().integer().min(0).max(500).default(75),
  TEXTRACT_ENABLED: yup.boolean().default(false),
  TEXTRACT_ACCESS_KEY_ID: yup.string().trim().default(""),
  TEXTRACT_SECRET_ACCESS_KEY: yup.string().trim().default(""),
  TEXTRACT_SESSION_TOKEN: yup.string().trim().default(""),
  TEXTRACT_MAX_ANALYSIS_AGE_SECONDS: yup
    .number()
    .integer()
    .min(60)
    .max(86400)
    .default(3600),
  TEXTRACT_POLL_DELAY_MS: yup
    .number()
    .integer()
    .min(100)
    .max(60000)
    .default(5000),
  TEXTRACT_MAX_GET_CALLS: yup.number().integer().min(1).max(2000).default(240),
  TEXTRACT_MAX_RESULT_PAGES: yup
    .number()
    .integer()
    .min(1)
    .max(500)
    .default(200),
  TEXTRACT_MAX_DOCUMENT_PAGES: yup
    .number()
    .integer()
    .min(1)
    .max(1000)
    .default(100),
  TEXTRACT_MIN_TEXT_CONFIDENCE: yup.number().min(0).max(100).default(90),
  TEXTRACT_MIN_CRITICAL_VALUE_CONFIDENCE: yup
    .number()
    .min(0)
    .max(100)
    .default(98),
  TEXTRACT_MIN_TABLE_CONFIDENCE: yup.number().min(0).max(100).default(95),
  S3_ACCESS_KEY_ID: yup.string().trim().default(""),
  S3_SECRET_ACCESS_KEY: yup.string().trim().default(""),
  S3_SESSION_TOKEN: yup.string().trim().default(""),
  S3_PRESIGNED_UPLOAD_EXPIRY_SECONDS: yup
    .number()
    .integer()
    .min(60)
    .max(900)
    .default(600),
  S3_PRESIGNED_DOWNLOAD_EXPIRY_SECONDS: yup
    .number()
    .integer()
    .min(30)
    .max(300)
    .default(60),
  REDIS_URL: yup
    .string()
    .test("redis-url", "Invalid Redis URL", (value) => {
      if (!value) return true;
      try {
        const url = new URL(value);
        return (
          ["redis:", "rediss:"].includes(url.protocol) &&
          /^\/\d*$/.test(url.pathname || "/")
        );
      } catch {
        return false;
      }
    })
    .default(""),
  POLICY_QUEUE_NAME: yup
    .string()
    .matches(/^[a-zA-Z][a-zA-Z0-9_-]{0,99}$/)
    .default("document-processing"),
  JOB_QUEUE_PREFIX: yup
    .string()
    .matches(/^[a-zA-Z][a-zA-Z0-9_-]{0,99}$/)
    .default("credit-risk-underwriting"),
  WORKER_CONCURRENCY: yup.number().integer().min(1).max(10).default(2),
  WORKER_HEALTH_PORT: yup.number().integer().min(1).max(65535).default(3002),
  JOB_MAX_ATTEMPTS: yup.number().integer().min(1).max(10).default(3),
  JOB_BACKOFF_MS: yup.number().integer().min(100).max(60000).default(1000),
  APPLICATION_MODE: yup
    .string()
    .oneOf(["underwriting", "legacy_demo"])
    .default("underwriting"),
  EVIDENCE_ENABLED: yup.boolean().default(false),
  INVESTIGATIONS_ENABLED: yup.boolean().default(false),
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
  if (
    settings.CHUNK_TARGET_TOKENS > settings.CHUNK_MAX_TOKENS ||
    settings.CHUNK_OVERLAP_TOKENS >= settings.CHUNK_TARGET_TOKENS
  )
    throw new Error("Invalid chunk size configuration");
  const { S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_SESSION_TOKEN } = settings;
  const hasS3Credentials = Boolean(S3_ACCESS_KEY_ID && S3_SECRET_ACCESS_KEY);
  if (
    Boolean(S3_ACCESS_KEY_ID) !== Boolean(S3_SECRET_ACCESS_KEY) ||
    (S3_SESSION_TOKEN && !hasS3Credentials)
  )
    throw new Error(
      "S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY must be configured together",
    );
  const s3Credentials = hasS3Credentials
    ? {
        accessKeyId: S3_ACCESS_KEY_ID,
        secretAccessKey: S3_SECRET_ACCESS_KEY,
        sessionToken: S3_SESSION_TOKEN || undefined,
      }
    : undefined;
  const {
    TEXTRACT_ACCESS_KEY_ID,
    TEXTRACT_SECRET_ACCESS_KEY,
    TEXTRACT_SESSION_TOKEN,
  } = settings;
  const hasTextractCredentials = Boolean(
    TEXTRACT_ACCESS_KEY_ID && TEXTRACT_SECRET_ACCESS_KEY,
  );
  if (
    Boolean(TEXTRACT_ACCESS_KEY_ID) !== Boolean(TEXTRACT_SECRET_ACCESS_KEY) ||
    (TEXTRACT_SESSION_TOKEN && !hasTextractCredentials)
  )
    throw new Error(
      "TEXTRACT_ACCESS_KEY_ID and TEXTRACT_SECRET_ACCESS_KEY must be configured together",
    );
  const textractCredentials = hasTextractCredentials
    ? {
        accessKeyId: TEXTRACT_ACCESS_KEY_ID,
        secretAccessKey: TEXTRACT_SECRET_ACCESS_KEY,
        sessionToken: TEXTRACT_SESSION_TOKEN || undefined,
      }
    : undefined;
  const {
    BEDROCK_ACCESS_KEY_ID,
    BEDROCK_SECRET_ACCESS_KEY,
    BEDROCK_SESSION_TOKEN,
  } = settings;
  const hasBedrockCredentials = Boolean(
    BEDROCK_ACCESS_KEY_ID && BEDROCK_SECRET_ACCESS_KEY,
  );
  if (
    Boolean(BEDROCK_ACCESS_KEY_ID) !== Boolean(BEDROCK_SECRET_ACCESS_KEY) ||
    (BEDROCK_SESSION_TOKEN && !hasBedrockCredentials)
  )
    throw new Error(
      "BEDROCK_ACCESS_KEY_ID and BEDROCK_SECRET_ACCESS_KEY must be configured together",
    );
  const bedrockCredentials = hasBedrockCredentials
    ? {
        accessKeyId: BEDROCK_ACCESS_KEY_ID,
        secretAccessKey: BEDROCK_SECRET_ACCESS_KEY,
        sessionToken: BEDROCK_SESSION_TOKEN || undefined,
      }
    : undefined;
  if (
    settings.LOCAL_WORKSPACE_ENABLED &&
    (settings.NODE_ENV === "production" ||
      settings.HOST !== "127.0.0.1" ||
      settings.TRUST_PROXY_HOPS !== 0 ||
      !["127.0.0.1", "localhost"].includes(
        new URL(settings.ALLOWED_ORIGIN).hostname,
      ))
  )
    throw new Error(
      "Local workspace requires development, loopback binding and a local frontend origin",
    );
  const databaseUrl = (env.DATABASE_URL ?? "")
    .trim()
    .replace(/^(['"])(.*)\1$/, "$2");
  return {
    metadataLlmEnabled: settings.POLICY_METADATA_LLM_ENABLED,
    metadataModel: (
      env.BEDROCK_METADATA_MODEL_ID ??
      env.BEDROCK_POLICY_MODEL_ID ??
      ""
    ).trim(),
    metadataConfidence: settings.POLICY_METADATA_CONFIDENCE,
    metadataMaximumPages: settings.POLICY_METADATA_MAX_PAGES,
    metadataMaximumCharacters: settings.POLICY_METADATA_MAX_CHARACTERS,
    allowSelfPolicyApproval:
      settings.NODE_ENV === "development" &&
      settings.POLICY_APPROVAL_MODE !== "independent",
    policyEmbeddingEnabled: settings.POLICY_EMBEDDING_ENABLED,
    policyEmbeddingProvider: settings.POLICY_EMBEDDING_PROVIDER,
    policyEmbeddingModel: settings.POLICY_EMBEDDING_MODEL,
    policyEmbeddingVersion: settings.POLICY_EMBEDDING_VERSION,
    policyEmbeddingDimensions: settings.POLICY_EMBEDDING_DIMENSIONS,
    policyEmbeddingBatchSize: settings.POLICY_EMBEDDING_BATCH_SIZE,
    policyEmbeddingMaxChunks: settings.POLICY_EMBEDDING_MAX_CHUNKS,
    policyEmbeddingBatchDelayMs: settings.POLICY_EMBEDDING_BATCH_DELAY_MS,
    localWorkspaceEnabled: settings.LOCAL_WORKSPACE_ENABLED,
    bedrockCredentials,
    cohereApiKey: (env.COHERE_API_KEY ?? "").trim(),
    chunkTargetTokens: settings.CHUNK_TARGET_TOKENS,
    chunkMaxTokens: settings.CHUNK_MAX_TOKENS,
    chunkOverlapTokens: settings.CHUNK_OVERLAP_TOKENS,
    textractEnabled: settings.TEXTRACT_ENABLED,
    textractCredentials,
    textractMaxAnalysisAgeSeconds: settings.TEXTRACT_MAX_ANALYSIS_AGE_SECONDS,
    textractPollDelayMs: settings.TEXTRACT_POLL_DELAY_MS,
    textractMaxGetCalls: settings.TEXTRACT_MAX_GET_CALLS,
    textractMaxResultPages: settings.TEXTRACT_MAX_RESULT_PAGES,
    textractMaxDocumentPages: settings.TEXTRACT_MAX_DOCUMENT_PAGES,
    textractMinTextConfidence: settings.TEXTRACT_MIN_TEXT_CONFIDENCE,
    textractMinCriticalValueConfidence:
      settings.TEXTRACT_MIN_CRITICAL_VALUE_CONFIDENCE,
    textractMinTableConfidence: settings.TEXTRACT_MIN_TABLE_CONFIDENCE,
    jobQueuePrefix: settings.JOB_QUEUE_PREFIX,
    redisUrl: settings.REDIS_URL,
    policyQueueName: settings.POLICY_QUEUE_NAME,
    workerConcurrency: settings.WORKER_CONCURRENCY,
    workerHealthPort: settings.WORKER_HEALTH_PORT,
    jobMaxAttempts: settings.JOB_MAX_ATTEMPTS,
    jobBackoffMs: settings.JOB_BACKOFF_MS,
    s3Region: env.AWS_REGION?.trim() || env.AWS_DEFAULT_REGION?.trim() || "",
    s3Bucket: env.S3_DOCUMENT_BUCKET?.trim() || env.S3_BUCKET?.trim() || "",
    s3Credentials,
    s3UploadExpirySeconds: settings.S3_PRESIGNED_UPLOAD_EXPIRY_SECONDS,
    s3DownloadExpirySeconds: settings.S3_PRESIGNED_DOWNLOAD_EXPIRY_SECONDS,
    embeddingUrl: (env.EMBEDDING_URL ?? "http://127.0.0.1:8081").trim(),
    embeddingApiKey: (env.EMBEDDING_API_KEY ?? "").trim(),
    embeddingRevision: (env.EMBEDDING_REVISION ?? "").trim(),
    applicationMode: settings.APPLICATION_MODE,
    authBaseUrl: (env.AUTH_BASE_URL ?? "").trim(),
    authJwksUrl: (env.AUTH_JWKS_URL ?? "").trim(),
    authIssuer: (env.AUTH_ISSUER ?? "").trim(),
    authAudience: (env.AUTH_AUDIENCE ?? "").trim(),
    evidenceEnabled: settings.EVIDENCE_ENABLED,
    investigationsEnabled: settings.INVESTIGATIONS_ENABLED,
    underwritingAssessmentEnabled:
      env.UNDERWRITING_ASSESSMENT_ENABLED === "true",
    underwritingAssessmentModel: (env.BEDROCK_ASSESSMENT_MODEL_ID ?? "").trim(),
    policyRagEnabled: env.POLICY_RAG_ENABLED === "true",
    policyRagModel: (env.BEDROCK_POLICY_MODEL_ID ?? "").trim(),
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
