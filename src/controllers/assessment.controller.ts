import type { Request, Response } from "express";

import type { AssessmentService } from "@services/assessment.service";
import { AppError } from "@utils/app-error";

const createAssessmentController = (service: AssessmentService) => {
  const list = async (
    request: Request<{ caseId: string }>,
    response: Response,
  ) =>
    response.json({ assessments: await service.list(request.params.caseId) });

  const find = async (
    request: Request<{ caseId: string; assessmentId: string }>,
    response: Response,
  ) =>
    response.json(
      await service.find(request.params.caseId, request.params.assessmentId),
    );

  const create = async (
    request: Request<{ caseId: string }>,
    response: Response,
  ) => {
    if (
      request.body !== undefined &&
      (request.body === null ||
        typeof request.body !== "object" ||
        Array.isArray(request.body) ||
        Object.keys(request.body).length)
    )
      throw new AppError(
        400,
        "INVALID_REQUEST",
        "Assessment inputs are loaded from verified case evidence; send an empty object",
      );
    const result = await service.create(
      request.params.caseId,
      request.get("Idempotency-Key"),
    );
    response.status(result.replayed ? 200 : 201).json(result.assessment);
  };

  return { list, find, create };
};

export default createAssessmentController;
