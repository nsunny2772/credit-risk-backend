import type { Request, Response } from "express";

import type { BorrowerService } from "@services/borrower.service";

const createBorrowerController = (service: BorrowerService) => {
  const list = async (_request: Request, response: Response) =>
    response.json({ borrowers: await service.list() });

  const borrower = async (
    request: Request<{ borrowerId: string }>,
    response: Response,
  ) => response.json(await service.workspace(request.params.borrowerId));

  const reviewCase = async (
    request: Request<{ caseId: string }>,
    response: Response,
  ) => response.json(await service.workspace(request.params.caseId, true));

  const evidence = async (
    request: Request<{ caseId: string }>,
    response: Response,
  ) => {
    const result = await service.workspace(request.params.caseId, true);
    response.json({
      caseId: result.reviewCase.id,
      assessmentDate: result.borrower.assessmentDate,
      evidence: result.evidence,
    });
  };

  const policies = async (_request: Request, response: Response) =>
    response.json({ policies: await service.policies() });

  return { list, borrower, reviewCase, evidence, policies };
};

export default createBorrowerController;
