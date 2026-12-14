import { z } from "zod";

import type { Config } from "@config";
import { AppError } from "@utils/app-error";

export const embeddingModel = "BAAI/bge-m3";
export const embeddingDimensions = 1024;
const vectorSchema = z.array(z.number().finite()).length(embeddingDimensions);

const createEmbeddingService = (
  config: Pick<
    Config,
    "embeddingUrl" | "embeddingApiKey" | "embeddingRevision"
  >,
  request: typeof fetch = fetch,
) => {
  const revision = config.embeddingRevision;
  const embed = async (texts: string[]) => {
    if (!/^[a-f0-9]{40}$/.test(revision))
      throw new AppError(
        503,
        "EMBEDDING_NOT_CONFIGURED",
        "Pin the BGE-M3 model revision before indexing or searching",
      );
    if (
      !texts.length ||
      texts.length > 16 ||
      texts.some((text) => !text.trim() || text.length > 24000)
    )
      throw new AppError(
        400,
        "INVALID_EMBEDDING_INPUT",
        "Use 1 to 16 bounded nonempty passages",
      );
    try {
      const endpoint = new URL(config.embeddingUrl);
      if (
        !["http:", "https:"].includes(endpoint.protocol) ||
        endpoint.username ||
        endpoint.password
      )
        throw new Error("Invalid endpoint");
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (config.embeddingApiKey)
        headers.Authorization = `Bearer ${config.embeddingApiKey}`;
      const info = await request(new URL("/info", endpoint), {
        headers,
        signal: AbortSignal.timeout(10000),
        redirect: "error",
      });
      if (!info.ok) throw new Error("Embedding service unavailable");
      z.object({
        model_id: z.literal(embeddingModel),
        model_sha: z.literal(revision),
      }).parse(await info.json());
      const response = await request(new URL("/embed", endpoint), {
        method: "POST",
        headers,
        body: JSON.stringify({
          inputs: texts,
          normalize: true,
          truncate: false,
        }),
        signal: AbortSignal.timeout(60000),
        redirect: "error",
      });
      if (!response.ok) throw new Error("Embedding failed");
      const vectors = z
        .array(vectorSchema)
        .length(texts.length)
        .parse(await response.json());
      return vectors.map((vector) => {
        const norm = Math.hypot(...vector);
        if (!Number.isFinite(norm) || norm === 0)
          throw new Error("Invalid vector norm");
        return vector.map((value) => value / norm);
      });
    } catch {
      throw new AppError(
        503,
        "EMBEDDING_UNAVAILABLE",
        "BGE-M3 embedding service is unavailable or model metadata does not match",
      );
    }
  };
  return { embed, revision };
};

export type EmbeddingService = ReturnType<typeof createEmbeddingService>;
export default createEmbeddingService;
