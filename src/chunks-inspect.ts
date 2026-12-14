import { readFile, stat } from "node:fs/promises";
import { parseArgs } from "node:util";

import { loadConfig } from "@config";
import { normalizedDocumentSchema } from "@models/extraction.model";
import { MAX_NORMALIZED_BYTES } from "@constants/extraction.constants";
import createPolicyChunker from "@services/documentService/policyChunking.service";
import { createTokenCounter } from "@utils/token-counter";

const run = async () => {
  if (process.env.NODE_ENV === "production")
    throw new Error("Chunk preview is development-only");
  const { values } = parseArgs({
    options: { file: { type: "string" } },
    strict: true,
  });
  if (!values.file)
    throw new Error("Use --file with a normalized extraction JSON file");
  if ((await stat(values.file)).size > MAX_NORMALIZED_BYTES)
    throw new Error("Extraction exceeds the size limit");
  const document = normalizedDocumentSchema.parse(
    JSON.parse(await readFile(values.file, "utf8")),
  );
  const config = loadConfig();
  const chunker = createPolicyChunker({
    tokens: createTokenCounter(),
    settings: {
      target: config.chunkTargetTokens,
      maximum: config.chunkMaxTokens,
      overlap: config.chunkOverlapTokens,
    },
  });
  const chunks = await chunker.chunk(document);
  console.log(
    JSON.stringify(
      {
        documentId: document.documentId,
        pipelineVersion: document.pipelineVersion,
        chunkingVersion: chunker.version,
        chunks,
      },
      null,
      2,
    ),
  );
};
run().catch((error) => {
  console.error(
    error instanceof Error ? error.message : "Chunk preview failed",
  );
  process.exitCode = 1;
});
