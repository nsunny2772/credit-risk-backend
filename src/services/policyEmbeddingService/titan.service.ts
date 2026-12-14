import { createHash } from "node:crypto";

import {
  BedrockRuntimeClient,
  InvokeModelCommand,
} from "@aws-sdk/client-bedrock-runtime";
import { z } from "zod";

import {
  EMBEDDING_ERRORS,
  TITAN_EMBEDDING_MODEL,
  TITAN_EMBEDDING_DIMENSIONS,
} from "@constants/policy-embedding.constants";
import type {
  PolicyEmbeddingProviderDependencies,
  PolicyEmbeddingProvider,
  EmbedTextsInput,
} from "@src/types/policy-embedding.types";
import { AppError } from "@utils/app-error";
import { throwError } from "@utils/throw-error";

const { NOT_CONFIGURED, INVALID, UNAVAILABLE, PERMANENT } = EMBEDDING_ERRORS;
const createTitanEmbeddingProvider = ({
  config,
  bedrockClient,
}: PolicyEmbeddingProviderDependencies): PolicyEmbeddingProvider => {
  const metadata = {
    provider: config.policyEmbeddingProvider,
    model: config.policyEmbeddingModel,
    modelVersion: config.policyEmbeddingVersion,
    dimensions: config.policyEmbeddingDimensions,
  };
  const profile = {
    ...metadata,
    id: createHash("sha256")
      .update(JSON.stringify({ format: "policy-embedding-l2-v1", ...metadata }))
      .digest("hex"),
  };
  const configured = Boolean(
    config.policyEmbeddingEnabled &&
    config.s3Region &&
    metadata.model === TITAN_EMBEDDING_MODEL &&
    metadata.modelVersion &&
    TITAN_EMBEDDING_DIMENSIONS.some(
      (dimensions) => dimensions === profile.dimensions,
    ),
  );
  const client =
    bedrockClient ??
    new BedrockRuntimeClient({
      region: config.s3Region,
      credentials: config.bedrockCredentials,
      maxAttempts: 1,
    });
  const embed = async ({ texts }: EmbedTextsInput) => {
    if (!configured) {
      const { code, message } = NOT_CONFIGURED;
      throwError(503, code, message);
    }
    if (
      !texts.length ||
      texts.length > config.policyEmbeddingBatchSize ||
      texts.some((text) => !text.trim() || text.length > 24000) ||
      texts.reduce((sum, text) => sum + text.length, 0) > 200000
    ) {
      const { code, message } = INVALID;
      throwError(422, code, message);
    }
    const signal = AbortSignal.timeout(45000);
    const vectors: number[][] = [];
    try {
      for (const inputText of texts) {
        const response = await client.send(
          new InvokeModelCommand({
            modelId: TITAN_EMBEDDING_MODEL,
            contentType: "application/json",
            accept: "application/json",
            body: JSON.stringify({
              inputText,
              dimensions: profile.dimensions,
              normalize: true,
              embeddingTypes: ["float"],
            }),
          }),
          { abortSignal: signal },
        );
        if (response.body.byteLength > 5000000) {
          const { code, message } = INVALID;
          throwError(503, code, message);
        }
        const parsed = z
          .object({
            embedding: z.array(z.number().finite()).length(profile.dimensions),
          })
          .safeParse(JSON.parse(Buffer.from(response.body).toString("utf8")));
        if (!parsed.success) {
          const { code, message } = INVALID;
          throwError(503, code, message);
        }
        const norm = Math.hypot(...parsed.data.embedding);
        if (!Number.isFinite(norm) || norm < 1e-12) {
          const { code, message } = INVALID;
          throwError(503, code, message);
        }
        vectors.push(parsed.data.embedding.map((value) => value / norm));
      }
      return vectors;
    } catch (error) {
      if (error instanceof AppError) throw error;
      const status =
        error && typeof error === "object" && "$metadata" in error
          ? (error.$metadata as { httpStatusCode?: number }).httpStatusCode
          : undefined;
      const permanent =
        (status !== undefined &&
          status >= 400 &&
          status < 500 &&
          status !== 429) ||
        (error instanceof Error && error.name === "CredentialsProviderError");
      const { code, message } = permanent ? PERMANENT : UNAVAILABLE;
      throwError(permanent ? 422 : 503, code, message);
    }
  };
  return { profile, configured, embed };
};
export default createTitanEmbeddingProvider;
