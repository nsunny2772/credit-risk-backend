import type { Request, Response } from "express";
import { z } from "zod";

import type { ChunkControllerDependencies } from "@src/types/chunking.types";
import { CHUNK_ERRORS } from "@constants/chunking.constants";
import { throwError } from "@utils/throw-error";

const { INVALID_QUERY, INVALID_REQUEST } = CHUNK_ERRORS;

const createPolicyChunkController = ({
  repository,
  requests,
}: ChunkControllerDependencies) => {
  const list = async (request: Request, response: Response) => {
    const query = z
      .object({
        runId: z.uuid().optional(),
        after: z.coerce.number().int().min(0).optional(),
      })
      .strict()
      .safeParse(request.query);
    if (!query.success) {
      const { code, message } = INVALID_QUERY;
      throwError(400, code, message);
    }
    const result = await repository.inspect({
      identity: response.locals.identity,
      organizationId: String(request.params.organizationId),
      id: String(request.params.documentId),
      ...query.data,
    });
    response.set("Cache-Control", "private, no-store").json(result);
  };
  const request = async (request: Request, response: Response) => {
    if (
      !z
        .object({})
        .strict()
        .safeParse(request.body ?? {}).success
    ) {
      const { code, message } = INVALID_REQUEST;
      throwError(400, code, message);
    }
    const result = await requests.request({
      identity: response.locals.identity,
      organizationId: String(request.params.organizationId),
      id: String(request.params.documentId),
    });
    response.status(202).set("Cache-Control", "private, no-store").json(result);
  };
  return { list, request };
};
export default createPolicyChunkController;
