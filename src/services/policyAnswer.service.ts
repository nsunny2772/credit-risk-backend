import {
  BedrockRuntimeClient,
  ConverseCommand,
} from "@aws-sdk/client-bedrock-runtime";
import { z } from "zod";

import {
  POLICY_RAG_ERRORS,
  POLICY_RAG_PROMPT,
} from "@constants/policy-rag.constants";
import type {
  PolicyAnswerDependencies,
  PolicyAnswerProvider,
} from "@src/types/policy-rag.types";
import { createLogger } from "@utils/logger";
import { throwError } from "@utils/throw-error";

const schema = z
  .object({
    status: z.enum(["answered", "insufficient_evidence"]),
    claims: z
      .array(
        z
          .object({
            text: z.string().trim().min(1).max(2000),
            citations: z
              .array(
                z
                  .object({
                    chunkId: z.uuid(),
                    quote: z.string().min(1).max(3000),
                  })
                  .strict(),
              )
              .min(1)
              .max(5),
          })
          .strict(),
      )
      .max(10),
  })
  .strict();
const createPolicyAnswerProvider = ({
  config,
}: PolicyAnswerDependencies): PolicyAnswerProvider => {
  const logger = createLogger(config.logLevel);
  const model = config.policyRagModel;
  const configured = Boolean(
    config.policyRagEnabled && model && config.s3Region,
  );
  const client = new BedrockRuntimeClient({
    region: config.s3Region || undefined,
    credentials: config.bedrockCredentials,
    maxAttempts: 1,
  });
  const answer: PolicyAnswerProvider["answer"] = async ({
    query,
    passages,
  }) => {
    if (!configured) {
      const { code, message } = POLICY_RAG_ERRORS.NOT_CONFIGURED;
      throwError(503, code, message);
    }
    let text: string;
    try {
      const started = performance.now();
      const response = await client.send(
        new ConverseCommand({
          modelId: model,
          system: [{ text: POLICY_RAG_PROMPT }],
          messages: [
            {
              role: "user",
              content: [
                {
                  text: JSON.stringify({
                    question: query,
                    passages: passages.map(({ chunkId, text }) => ({
                      chunkId,
                      text,
                    })),
                  }),
                },
              ],
            },
          ],
          inferenceConfig: { maxTokens: 2500, temperature: 0 },
        }),
        { abortSignal: AbortSignal.timeout(60000) },
      );
      logger.info("policy_answer_usage", {
        model,
        inputTokens: response.usage?.inputTokens ?? null,
        outputTokens: response.usage?.outputTokens ?? null,
        totalTokens: response.usage?.totalTokens ?? null,
        durationMs: Math.round(performance.now() - started),
      });
      if (response.stopReason !== "end_turn")
        throw new Error("INCOMPLETE_RESPONSE");
      text = (response.output?.message?.content ?? [])
        .map((block) => block.text ?? "")
        .join("");
    } catch {
      const { code, message } = POLICY_RAG_ERRORS.UNAVAILABLE;
      throwError(503, code, message);
    }
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      value = null;
    }
    const parsed = schema.safeParse(value);
    if (
      !parsed.success ||
      (parsed.data.status === "answered") !== Boolean(parsed.data.claims.length)
    ) {
      const { code, message } = POLICY_RAG_ERRORS.INVALID;
      throwError(502, code, message);
    }
    return parsed.data;
  };
  return { configured, model, answer };
};
export default createPolicyAnswerProvider;
