import type { Request, Response } from "express";

import type { BorrowerExtractionApi } from "@src/types/borrower-extraction.types";

const createBorrowerExtractionController = (service: BorrowerExtractionApi) => {
  const request = async (request: Request, response: Response) => {
    const result = await service.request({
      identity: response.locals.identity,
      organizationId: String(request.params.organizationId),
      id: String(request.params.documentId),
    });
    response.status(202).set("Cache-Control", "private, no-store").json(result);
  };
  const inspect = async (request: Request, response: Response) => {
    const result = await service.inspect({
      identity: response.locals.identity,
      organizationId: String(request.params.organizationId),
      id: String(request.params.documentId),
    });
    response.set("Cache-Control", "private, no-store").json(result);
  };
  return { request, inspect };
};
export default createBorrowerExtractionController;
