import type { Request, Response } from "express";
import { z } from "zod";

import type { ReportService } from "@src/types/report.types";
import { throwError } from "@utils/throw-error";

const createReportController = (service: ReportService) => {
  const create = async (request: Request, response: Response) => {
    const key = z.uuid().safeParse(request.header("Idempotency-Key"));
    const body = z.object({}).strict().safeParse(request.body);
    if (!key.success || !body.success)
      throwError(
        400,
        "INVALID_REPORT_REQUEST",
        "Provide an empty body and UUID Idempotency-Key",
      );
    const result = await service.create({
      requestKey: key.data,
      identity: response.locals.identity,
      organizationId: String(request.params.organizationId),
      id: String(request.params.applicationId),
      assessmentId: z.uuid().parse(request.params.assessmentId),
    });
    response.status(201).set("Cache-Control", "private, no-store").json(result);
  };
  const download = async (request: Request, response: Response) => {
    const result = await service.download({
      reportId: z.uuid().parse(request.params.reportId),
      identity: response.locals.identity,
      organizationId: String(request.params.organizationId),
      id: String(request.params.applicationId),
      assessmentId: z.uuid().parse(request.params.assessmentId),
    });
    response.set("Cache-Control", "private, no-store").json(result);
  };
  const list = async (request: Request, response: Response) => {
    const result = await service.list({
      identity: response.locals.identity,
      organizationId: String(request.params.organizationId),
      id: String(request.params.applicationId),
      assessmentId: z.uuid().parse(request.params.assessmentId),
    });
    response.set("Cache-Control", "private, no-store").json(result);
  };
  return { create, download, list };
};
export default createReportController;
