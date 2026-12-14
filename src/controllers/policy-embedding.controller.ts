import type { Request, Response } from "express";
import { z } from "zod";

import { EMBEDDING_ERRORS } from "@constants/policy-embedding.constants";
import type { PolicyEmbeddingApiService } from "@src/types/policy-embedding.types";
import { throwError } from "@utils/throw-error";

const { INVALID } = EMBEDDING_ERRORS;
const createPolicyEmbeddingController = (
  service: PolicyEmbeddingApiService,
) => {
  const accept = async (request: Request, response: Response) => {
    const input = z
      .object({
        chunkRunId: z.uuid(),
        reason: z.string().trim().min(10).max(1000),
      })
      .strict()
      .safeParse(request.body);
    if (!input.success) {
      const { code, message } = INVALID;
      throwError(400, code, message);
    }
    const result = await service.accept({
      identity: response.locals.identity,
      organizationId: String(request.params.organizationId),
      id: String(request.params.documentId),
      ...input.data,
    });
    response.set("Cache-Control", "private, no-store").json(result);
  };
  const request = async (request: Request, response: Response) => {
    const input = z
      .object({ chunkRunId: z.uuid() })
      .strict()
      .safeParse(request.body);
    if (!input.success) {
      const { code, message } = INVALID;
      throwError(400, code, message);
    }
    const result = await service.request({
      identity: response.locals.identity,
      organizationId: String(request.params.organizationId),
      id: String(request.params.documentId),
      ...input.data,
    });
    response.status(202).set("Cache-Control", "private, no-store").json(result);
  };
  const inspect = async (request: Request, response: Response) => {
    const result = await service.inspect({
      identity: response.locals.identity,
      organizationId: String(request.params.organizationId),
      id: String(request.params.documentId),
    });
    response.set("Cache-Control", "private, no-store").json(result);
  };
  return { accept, request, inspect };
};
export default createPolicyEmbeddingController;
