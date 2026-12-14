import type { Request, Response } from "express";
import { z } from "zod";

import { AssessmentAgentRole } from "@constants/assessment-tools.constants";
import type { UnderwritingAssessmentService } from "@src/types/underwriting-assessment.types";
import { throwError } from "@utils/throw-error";

const createUnderwritingAssessmentController = (
  service: UnderwritingAssessmentService,
) => {
  const start = async (request: Request, response: Response) => {
    const input = z
      .object({ policyVersionId: z.uuid(), assessmentDate: z.iso.date() })
      .strict()
      .safeParse(request.body);
    const key = z.uuid().safeParse(request.header("Idempotency-Key"));
    if (!input.success || !key.success)
      throwError(
        400,
        "INVALID_ASSESSMENT",
        "Provide a policy version, date and UUID Idempotency-Key",
      );
    const result = await service.start({
      ...input.data,
      requestKey: key.data,
      identity: response.locals.identity,
      organizationId: String(request.params.organizationId),
      id: String(request.params.applicationId),
    });
    response.status(202).set("Cache-Control", "private, no-store").json(result);
  };
  const retry = async (request: Request, response: Response) => {
    const input = z
      .object({ agent: z.enum(AssessmentAgentRole) })
      .strict()
      .safeParse(request.body);
    const key = z.uuid().safeParse(request.header("Idempotency-Key"));
    const id = z.uuid().safeParse(request.params.assessmentId);
    if (!input.success || !key.success || !id.success)
      throwError(
        400,
        "INVALID_ASSESSMENT_RETRY",
        "Provide a failed agent and UUID Idempotency-Key",
      );
    const result = await service.retry({
      ...input.data,
      requestKey: key.data,
      assessmentId: id.data,
      identity: response.locals.identity,
      organizationId: String(request.params.organizationId),
      id: String(request.params.applicationId),
    });
    response.status(202).set("Cache-Control", "private, no-store").json(result);
  };
  const find = async (request: Request, response: Response) => {
    const id = z.uuid().safeParse(request.params.assessmentId);
    if (!id.success)
      throwError(400, "INVALID_ASSESSMENT", "Provide a valid assessment ID");
    const result = await service.find({
      assessmentId: id.data,
      identity: response.locals.identity,
      organizationId: String(request.params.organizationId),
      id: String(request.params.applicationId),
    });
    response.set("Cache-Control", "private, no-store").json(result);
  };
  const list = async (request: Request, response: Response) => {
    const result = await service.list({
      identity: response.locals.identity,
      organizationId: String(request.params.organizationId),
      id: String(request.params.applicationId),
    });
    response.set("Cache-Control", "private, no-store").json(result);
  };
  return { start, retry, find, list };
};
export default createUnderwritingAssessmentController;
