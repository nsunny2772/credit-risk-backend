import type { Request, Response } from "express";
import { z } from "zod";

import type { DocumentService } from "@src/types/document.types";
import { AppError } from "@utils/app-error";

const createPolicyExtractionController = (service: DocumentService) => {
  const inspect = async (request: Request, response: Response) => {
    const query = z
      .object({ page: z.coerce.number().int().min(1).max(1000).default(1) })
      .strict()
      .safeParse(request.query);
    if (!query.success)
      throw new AppError(
        400,
        "INVALID_EXTRACTION_QUERY",
        "Select a valid extraction page",
      );
    const result = await service.inspect({
      identity: response.locals.identity,
      organizationId: String(request.params.organizationId),
      id: String(request.params.documentId),
      page: query.data.page,
    });
    response.set("Cache-Control", "private, no-store").json(result);
  };
  const rawDownload = async (request: Request, response: Response) => {
    const query = z
      .object({ part: z.coerce.number().int().min(1).max(500).default(1) })
      .strict()
      .safeParse(request.query);
    if (!query.success)
      throw new AppError(
        400,
        "INVALID_EXTRACTION_QUERY",
        "Select a valid raw result part",
      );
    const result = await service.rawDownload({
      identity: response.locals.identity,
      organizationId: String(request.params.organizationId),
      id: String(request.params.documentId),
      part: query.data.part,
    });
    response.set("Cache-Control", "private, no-store").json(result);
  };
  return { inspect, rawDownload };
};
export default createPolicyExtractionController;
