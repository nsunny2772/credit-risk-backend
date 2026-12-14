import type { Request, Response } from "express";
import { z } from "zod";

import type { OperationsService } from "@src/types/operations.types";
import { throwError } from "@utils/throw-error";

const createOperationsController = (service: OperationsService) => {
  const inspect = async (request: Request, response: Response) => {
    const input = z
      .object({
        state: z
          .enum(["failed", "active", "waiting", "delayed"])
          .default("failed"),
      })
      .strict()
      .safeParse(request.query);
    if (!input.success)
      throwError(
        400,
        "INVALID_JOB_STATE",
        "Use failed, active, waiting or delayed",
      );
    const result = await service.inspect({
      ...input.data,
      identity: response.locals.identity,
      organizationId: String(request.params.organizationId),
    });
    response.set("Cache-Control", "private, no-store").json(result);
  };
  return { inspect };
};
export default createOperationsController;
