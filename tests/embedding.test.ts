import assert from "node:assert/strict";

import { loadConfig } from "@config";
import createEmbeddingService, {
  embeddingModel,
} from "@services/embedding.service";

const config = loadConfig({ EMBEDDING_REVISION: "a".repeat(40) });
const vector = Array.from({ length: 1024 }, (_, index) =>
  index === 0 ? 1 : 0,
);

describe("BGE-M3 embeddings", () => {
  const request =
    (metadata: unknown, output: unknown): typeof fetch =>
    async (input, init) => {
      if (String(input).endsWith("/info")) return Response.json(metadata);
      assert.deepEqual(JSON.parse(String(init?.body)), {
        inputs: ["overdue instalment"],
        normalize: true,
        truncate: false,
      });
      return Response.json(output);
    };
  const info = {
    model_id: embeddingModel,
    model_sha: config.embeddingRevision,
  };
  it("validates model identity and revision and normalizes finite 1024-dimensional vectors", async () => {
    const service = createEmbeddingService(
      config,
      request(info, [vector.map((v) => v * 3)]),
    );
    assert.deepEqual(await service.embed(["overdue instalment"]), [vector]);
  });
  it("rejects wrong models/revisions, wrong dimensions and zero vectors", async () => {
    for (const [metadata, output] of [
      [{ ...info, model_id: "another-model" }, [vector]],
      [{ ...info, model_sha: "b".repeat(40) }, [vector]],
      [info, [[1, 2]]],
      [info, [Array(1024).fill(0)]],
    ]) {
      await assert.rejects(
        createEmbeddingService(config, request(metadata, output)).embed([
          "overdue instalment",
        ]),
        /unavailable/,
      );
    }
  });
  it("requires a pinned model revision before making network calls", async () => {
    await assert.rejects(
      createEmbeddingService({ ...config, embeddingRevision: "" }).embed([
        "overdue",
      ]),
      /Pin the BGE/,
    );
  });
});
