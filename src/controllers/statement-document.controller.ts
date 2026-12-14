import type { Request, Response } from "express";

import type { StatementDocumentService } from "@services/statement-document.service";

const createStatementDocumentController = (
  service: StatementDocumentService,
) => {
  const list = async (
    request: Request<{ caseId: string; requestId: string }>,
    response: Response,
  ) =>
    response.json({
      documents: await service.list(
        request.params.caseId,
        request.params.requestId,
      ),
    });

  const content = async (
    request: Request<{ caseId: string; documentId: string }>,
    response: Response,
  ) => {
    const image = await service.content(
      request.params.caseId,
      request.params.documentId,
    );
    response
      .set({
        "Content-Type": "image/png",
        "Cache-Control": "private, no-store",
        "Content-Disposition": `inline; filename="${request.params.documentId}.png"`,
      })
      .send(image);
  };

  const create = async (
    request: Request<{ caseId: string; requestId: string }>,
    response: Response,
  ) => {
    const result = await service.create(
      request.params.caseId,
      request.params.requestId,
      request.get("Idempotency-Key"),
      request.body,
    );
    response.status(result.replayed ? 200 : 201).json(result.document);
  };

  return { list, content, create };
};

export default createStatementDocumentController;
