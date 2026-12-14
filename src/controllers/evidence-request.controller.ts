import type { Request, Response } from "express";

import type { EvidenceRequestService } from "@services/evidence-request.service";

const createEvidenceRequestController = (service: EvidenceRequestService) => {
  const list = async (
    request: Request<{ caseId: string }>,
    response: Response,
  ) => response.json({ requests: await service.list(request.params.caseId) });

  const create = async (
    request: Request<{ caseId: string }>,
    response: Response,
  ) => {
    const result = await service.create(
      request.params.caseId,
      request.body,
      request.get("Idempotency-Key"),
    );
    response.status(result.replayed ? 200 : 201).json(result.request);
  };

  return { list, create };
};

export default createEvidenceRequestController;
