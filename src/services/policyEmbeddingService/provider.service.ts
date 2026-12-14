import { createHash } from "node:crypto";

import { z } from "zod";

import { EMBEDDING_ERRORS } from "@constants/policy-embedding.constants";
import type {
  PolicyEmbeddingProviderDependencies,
  PolicyEmbeddingProvider,
  EmbedTextsInput,
} from "@src/types/policy-embedding.types";
import { throwError } from "@utils/throw-error";
import { AppError } from "@utils/app-error";
import createTitanEmbeddingProvider from "@services/policyEmbeddingService/titan.service";

const { NOT_CONFIGURED, INVALID, UNAVAILABLE, PERMANENT } = EMBEDDING_ERRORS;
const createPolicyEmbeddingProvider = ({
  config,
  request = fetch,
  bedrockClient,
}: PolicyEmbeddingProviderDependencies): PolicyEmbeddingProvider => {
  if (config.policyEmbeddingProvider === "bedrock")
    return createTitanEmbeddingProvider({ config, bedrockClient });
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
    metadata.provider === "cohere" &&
    metadata.model &&
    metadata.modelVersion &&
    config.cohereApiKey,
  );
  const embed = async ({ texts, inputType }: EmbedTextsInput) => {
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
    try {
      const response = await request("https://api.cohere.com/v2/embed", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.cohereApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: profile.model,
          texts,
          input_type: inputType,
          embedding_types: ["float"],
          output_dimension: profile.dimensions,
          truncate: "NONE",
        }),
        signal: AbortSignal.timeout(45000),
        redirect: "error",
      });
      if (!response.ok) {
        const retryable = response.status === 429 || response.status >= 500;
        const { code, message } = retryable ? UNAVAILABLE : PERMANENT;
        throwError(retryable ? 503 : 422, code, message);
      }
      const body = await response.text();
      if (body.length > 5000000) {
        const { code, message } = INVALID;
        throwError(503, code, message);
      }
      const parsed = z
        .object({
          embeddings: z.object({
            float: z
              .array(z.array(z.number().finite()).length(profile.dimensions))
              .length(texts.length),
          }),
        })
        .safeParse(JSON.parse(body));
      if (!parsed.success) {
        const { code, message } = INVALID;
        throwError(503, code, message);
      }
      const vectors = parsed.data.embeddings.float.map((vector) => {
        const norm = Math.hypot(...vector);
        if (!Number.isFinite(norm) || norm < 1e-12) {
          const { code, message } = INVALID;
          throwError(503, code, message);
        }
        return vector.map((value) => value / norm);
      });
      return vectors;
    } catch (error) {
      if (error instanceof AppError) throw error;
      const { code, message } = UNAVAILABLE;
      throwError(503, code, message);
    }
  };
  return { profile, configured, embed };
};
export default createPolicyEmbeddingProvider;
