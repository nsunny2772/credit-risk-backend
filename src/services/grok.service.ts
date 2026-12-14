import { z } from "zod";

import { AppError } from "@utils/app-error";

const responseSchema = z.object({
  status: z.literal("completed"),
  output: z.array(z.record(z.string(), z.unknown())).max(50),
});

export interface GrokRequest {
  instructions: string;
  input: Record<string, unknown>[];
  tools: Record<string, unknown>[];
}

export interface GrokModel {
  model: string;
  respond: (
    request: GrokRequest,
    signal: AbortSignal,
  ) => Promise<z.infer<typeof responseSchema>>;
}

const createGrokService = (
  settings: { apiKey: string; model: string },
  request: typeof fetch = fetch,
): GrokModel => {
  if (!settings.apiKey.trim() || !settings.model.trim())
    throw new AppError(
      503,
      "MODEL_NOT_CONFIGURED",
      "Grok API key and model are required",
    );

  const respond = async (body: GrokRequest, signal: AbortSignal) => {
    const response = await request("https://api.x.ai/v1/responses", {
      method: "POST",
      signal,
      headers: {
        Authorization: `Bearer ${settings.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        ...body,
        model: settings.model,
        store: false,
        include: ["reasoning.encrypted_content"],
        max_output_tokens: 4000,
        parallel_tool_calls: false,
      }),
    });
    if (!response.ok)
      throw new AppError(502, "MODEL_UNAVAILABLE", "Grok request failed");
    const text = await response.text();
    if (text.length > 200000)
      throw new AppError(
        502,
        "INVALID_MODEL_RESPONSE",
        "Grok response exceeded the limit",
      );
    const result = responseSchema.safeParse(JSON.parse(text));
    if (!result.success)
      throw new AppError(
        502,
        "INVALID_MODEL_RESPONSE",
        "Grok response is incomplete or invalid",
      );
    return result.data;
  };

  return { model: settings.model, respond };
};

export default createGrokService;
