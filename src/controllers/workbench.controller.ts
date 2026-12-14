import type { Request, Response } from "express";

import type { WorkbenchService } from "@services/workbench.service";

const createWorkbenchController = (service: WorkbenchService) => {
  const portfolio = async (_request: Request, response: Response) =>
    response.json({ borrowers: await service.portfolio() });
  const queue = async (_request: Request, response: Response) =>
    response.json(await service.queue());
  const activity = async (_request: Request, response: Response) =>
    response.json({ events: await service.activity(), limit: 200 });
  const caseActivity = async (
    request: Request<{ caseId: string }>,
    response: Response,
  ) =>
    response.json({
      events: await service.activity(request.params.caseId),
      limit: 200,
    });
  const investigationEvent = async (
    request: Request<{ caseId: string; sequence: string }>,
    response: Response,
  ) =>
    response.json(
      await service.investigationEvent(
        request.params.caseId,
        request.params.sequence,
      ),
    );
  const policyConfiguration = async (_request: Request, response: Response) =>
    response.json({ checks: await service.policyConfiguration() });

  return {
    portfolio,
    queue,
    activity,
    caseActivity,
    investigationEvent,
    policyConfiguration,
  };
};

export default createWorkbenchController;
