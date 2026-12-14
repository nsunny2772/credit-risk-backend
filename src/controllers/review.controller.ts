import type { Request, Response } from "express";
import { z } from "zod";

import { ReviewAction } from "@constants/review.constants";
import type { ReviewService } from "@src/types/review.types";
import { throwError } from "@utils/throw-error";

const createReviewController = (service: ReviewService) => {
  const read = async (request: Request, response: Response) => {
    const result = await service.read({
      identity: response.locals.identity,
      organizationId: String(request.params.organizationId),
      id: String(request.params.applicationId),
      assessmentId: z.uuid().parse(request.params.assessmentId),
    });
    response.set("Cache-Control", "private, no-store").json(result);
  };
  const history = async (request: Request, response: Response) => {
    const input = z
      .object({ beforeRevision: z.coerce.number().int().positive().optional() })
      .strict()
      .safeParse(request.query);
    if (!input.success)
      throwError(
        400,
        "INVALID_REVIEW_CURSOR",
        "Provide a valid review revision cursor",
      );
    const result = await service.history({
      ...input.data,
      identity: response.locals.identity,
      organizationId: String(request.params.organizationId),
      id: String(request.params.applicationId),
      assessmentId: z.uuid().parse(request.params.assessmentId),
    });
    response.set("Cache-Control", "private, no-store").json(result);
  };
  const act = async (request: Request, response: Response) => {
    const input = z
      .object({
        action: z.enum(ReviewAction),
        reason: z.string().trim().min(20).max(4000),
        expectedRevision: z.number().int().nonnegative(),
        acknowledgeLimitations: z.boolean().default(false),
      })
      .strict()
      .safeParse(request.body);
    const key = z.uuid().safeParse(request.header("Idempotency-Key"));
    if (!input.success || !key.success)
      throwError(
        400,
        "INVALID_REVIEW_ACTION",
        "Provide an action, reason, expected revision and UUID Idempotency-Key",
      );
    const result = await service.act({
      ...input.data,
      requestKey: key.data,
      identity: response.locals.identity,
      organizationId: String(request.params.organizationId),
      id: String(request.params.applicationId),
      assessmentId: z.uuid().parse(request.params.assessmentId),
    });
    response.status(201).set("Cache-Control", "private, no-store").json(result);
  };
  return { read, history, act };
};
export default createReviewController;
