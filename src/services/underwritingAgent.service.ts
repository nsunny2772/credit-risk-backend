import {
  BedrockRuntimeClient,
  ConverseCommand,
  type Message,
  type ToolInputSchema,
} from "@aws-sdk/client-bedrock-runtime";
import { z } from "zod";

import {
  ASSESSMENT_PROMPT,
  NOVA_LLM_MODEL,
} from "@constants/underwriting-assessment.constants";
import { AssessmentToolName as Tool } from "@constants/assessment-tools.constants";
import { underwritingAgentResultSchema } from "@models/underwriting-assessment.model";
import type {
  UnderwritingAgentInput,
  AssessmentToolSchemaInput,
} from "@src/types/underwriting-assessment.types";
import type { Config } from "@config";
import { createLogger } from "@utils/logger";
import { throwError } from "@utils/throw-error";

const createToolSchema = ({
  name,
  model,
}: AssessmentToolSchemaInput): ToolInputSchema => {
  if (name === Tool.POLICY_SEARCH)
    return {
      json: {
        type: "object",
        properties: { query: { type: "string", maxLength: 2000 } },
        required: ["query"],
        ...(model === NOVA_LLM_MODEL ? {} : { additionalProperties: false }),
      },
    };
  if (name === Tool.POLICY_SOURCE)
    return {
      json: {
        type: "object",
        properties: { chunkId: { type: "string" } },
        required: ["chunkId"],
        ...(model === NOVA_LLM_MODEL ? {} : { additionalProperties: false }),
      },
    };
  if (name === Tool.EVIDENCE)
    return {
      json: {
        type: "object",
        properties: { after: { type: "string" } },
        ...(model === NOVA_LLM_MODEL ? {} : { additionalProperties: false }),
      },
    };
  return {
    json: {
      type: "object",
      properties: {},
      ...(model === NOVA_LLM_MODEL ? {} : { additionalProperties: false }),
    },
  };
};
const createUnderwritingAgent = (config: Config) => {
  const logger = createLogger(config.logLevel);
  const client = new BedrockRuntimeClient({
    region: config.s3Region || undefined,
    credentials: config.bedrockCredentials,
    maxAttempts: 1,
  });
  const execute = async ({
    agent,
    tools,
    model,
    assessmentId,
  }: UnderwritingAgentInput) => {
    const known = new Map<string, string>();
    const required = new Set<string>();
    const messages: Message[] = [
      {
        role: "user",
        content: [
          {
            text: `Investigate ${agent} using your assigned tools. Surface evidence gaps, preserve source references and do not make a lending decision.`,
          },
        ],
      },
    ];
    const signal = AbortSignal.timeout(180000);
    let contextBytes = 0;
    for (let turn = 0; turn < 8; turn += 1) {
      const started = performance.now();
      const response = await client.send(
        new ConverseCommand({
          modelId: model,
          system: [{ text: ASSESSMENT_PROMPT }],
          messages,
          inferenceConfig: { maxTokens: 2500, temperature: 0 },
          toolConfig: {
            tools: tools.permissions.map((name) => ({
              toolSpec: {
                name,
                description: `Read-only ${name}; tenant/application/policy context is fixed by the server`,
                inputSchema: createToolSchema({ name, model }),
              },
            })),
          },
        }),
        { abortSignal: signal },
      );
      logger.info("assessment_model_usage", {
        assessmentId,
        agent,
        turn,
        model,
        inputTokens: response.usage?.inputTokens ?? null,
        outputTokens: response.usage?.outputTokens ?? null,
        totalTokens: response.usage?.totalTokens ?? null,
        durationMs: Math.round(performance.now() - started),
        stopReason: response.stopReason,
      });
      const content = response.output?.message?.content ?? [];
      const uses = content.flatMap((block) =>
        block.toolUse ? [block.toolUse] : [],
      );
      if (uses.length) {
        if (uses.length > 5 || response.stopReason !== "tool_use")
          throwError(
            502,
            "INVALID_AGENT_RESPONSE",
            "Agent tool response is invalid",
          );
        messages.push({ role: "assistant", content });
        const results: NonNullable<Message["content"]> = [];
        for (const use of uses) {
          const name = z.enum(Tool).parse(use.name);
          if (!use.toolUseId)
            throwError(
              502,
              "INVALID_AGENT_RESPONSE",
              "Agent tool identifier is missing",
            );
          const result = await tools.invoke({ name, arguments: use.input });
          if (result.status === "ok") {
            required.add(name);
            const value = result.data;
            if (value && typeof value === "object") {
              if (name === Tool.APPLICATION && "id" in value)
                known.set(`application:${value.id}`, "");
              if (name === Tool.METRICS && "runId" in value)
                known.set(`metric:${value.runId}`, "");
              if (
                name === Tool.EVIDENCE &&
                "documents" in value &&
                Array.isArray(value.documents)
              )
                for (const document of value.documents) {
                  const parsed = z.object({ id: z.uuid() }).safeParse(document);
                  if (parsed.success)
                    known.set(`document:${parsed.data.id}`, "");
                }
            }
          }
          const serialized = JSON.stringify(result);
          contextBytes += serialized.length;
          if (serialized.length > 30000 || contextBytes > 100000)
            throwError(
              422,
              "ASSESSMENT_CONTEXT_LIMIT",
              "Agent context limit reached",
            );
          results.push({
            toolResult: {
              toolUseId: use.toolUseId,
              status: result.status === "ok" ? "success" : "error",
              content: [{ text: serialized }],
            },
          });
        }
        messages.push({ role: "user", content: results });
        continue;
      }
      if (
        response.stopReason !== "end_turn" ||
        !required.has(Tool.APPLICATION) ||
        !required.has(Tool.EVIDENCE)
      )
        throwError(
          502,
          "INCOMPLETE_AGENT_RESPONSE",
          "Required evidence lookups were not completed",
        );
      const text = content.map((block) => block.text ?? "").join("");
      const result = underwritingAgentResultSchema.parse(JSON.parse(text));
      const sources = tools.getPolicySources();
      for (const finding of result.findings) {
        if (
          finding.category === "policy_observation" &&
          !finding.references.some((reference) => reference.type === "policy")
        )
          throwError(
            502,
            "INVALID_AGENT_CITATION",
            "Policy findings require source citations",
          );
        for (const reference of finding.references) {
          if (reference.type === "policy") {
            const source = sources.find(
              (passage) => passage.chunkId === reference.id,
            );
            if (
              !source ||
              !reference.quote ||
              !source.text.includes(reference.quote)
            )
              throwError(
                502,
                "INVALID_AGENT_CITATION",
                "Agent policy citation does not match retrieved evidence",
              );
          } else if (!known.has(`${reference.type}:${reference.id}`))
            throwError(
              502,
              "INVALID_AGENT_CITATION",
              "Agent evidence reference was not observed",
            );
        }
      }
      return { ...result, policySources: sources };
    }
    throwError(
      422,
      "ASSESSMENT_TOOL_LIMIT",
      "Agent did not finish within its tool budget",
    );
  };
  return { execute };
};
export default createUnderwritingAgent;
