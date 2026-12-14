import type { Request, Response } from "express";

import type { InvestigationService } from "@services/investigation.service";

const createInvestigationController = (service: InvestigationService) => {
  const capabilities = (_request: Request, response: Response) =>
    response.json(service.capabilities());
  const latest = async (
    request: Request<{ caseId: string }>,
    response: Response,
  ) => response.json({ run: await service.latest(request.params.caseId) });
  const find = async (
    request: Request<{ caseId: string; runId: string }>,
    response: Response,
  ) =>
    response.json(
      await service.find(request.params.caseId, request.params.runId),
    );
  const create = async (
    request: Request<{ caseId: string }>,
    response: Response,
  ) =>
    response
      .status(202)
      .json(
        await service.create(
          request.params.caseId,
          request.get("Idempotency-Key"),
          request.body,
        ),
      );
  const retry = async (
    request: Request<{ caseId: string; runId: string }>,
    response: Response,
  ) =>
    response
      .status(202)
      .json(
        await service.retry(
          request.params.caseId,
          request.params.runId,
          request.get("Idempotency-Key"),
          request.body,
        ),
      );
  return { capabilities, latest, find, create, retry };
};

export default createInvestigationController;
