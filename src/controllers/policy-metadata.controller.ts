import type { Request, Response } from "express";

import type {
  MetadataService,
  MetadataControllerContext,
} from "@src/types/policy-metadata.types";
import { metadataReviewSchema } from "@models/policy-metadata.model";
import { METADATA_ERRORS } from "@constants/policy-metadata.constants";
import { throwError } from "@utils/throw-error";

const createMetadataController = (service: MetadataService) => {
  const context = ({ request, response }: MetadataControllerContext) => ({
    identity: response.locals.identity,
    organizationId: String(request.params.organizationId),
    id: String(request.params.documentId),
  });
  const inspect = async (request: Request, response: Response) => {
    const result = await service.inspect(context({ request, response }));
    response.set("Cache-Control", "private, no-store").json(result);
  };
  const retry = async (request: Request, response: Response) => {
    const result = await service.request(context({ request, response }));
    response.status(202).json(result);
  };
  const review = async (request: Request, response: Response) => {
    const parsed = metadataReviewSchema.safeParse(request.body);
    if (!parsed.success) {
      const { code, message } = METADATA_ERRORS.INVALID;
      throwError(400, code, message);
    }
    const result = await service.review({
      ...context({ request, response }),
      ...parsed.data,
    });
    response.json(result);
  };
  return { inspect, retry, review };
};
export default createMetadataController;
