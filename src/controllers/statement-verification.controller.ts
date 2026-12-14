import type { Request, Response } from "express";

import type { StatementVerificationService } from "@services/statement-verification.service";

const createStatementVerificationController = (
  service: StatementVerificationService,
) => {
  const list = async (
    request: Request<{ caseId: string; documentId: string }>,
    response: Response,
  ) =>
    response.json({
      verifications: await service.list(
        request.params.caseId,
        request.params.documentId,
      ),
    });
  const create = async (
    request: Request<{ caseId: string; documentId: string }>,
    response: Response,
  ) => {
    const result = await service.create(
      request.params.caseId,
      request.params.documentId,
      request.get("Idempotency-Key"),
      request.body,
    );
    response.status(result.replayed ? 200 : 201).json(result.verification);
  };

  return { list, create };
};

export default createStatementVerificationController;
