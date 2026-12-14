import type { Request, Response } from "express";

import { financialCalculationSchema } from "@models/financial-metrics.model";
import { FINANCIAL_ERRORS } from "@constants/financial-metrics.constants";
import type { FinancialMetricsService } from "@src/types/financial-metrics.types";
import { throwError } from "@utils/throw-error";

const createFinancialMetricsController = (service: FinancialMetricsService) => {
  const calculate = async (request: Request, response: Response) => {
    const input = financialCalculationSchema.safeParse(request.body);
    if (!input.success) {
      const { code, message } = FINANCIAL_ERRORS.INVALID;
      throwError(400, code, message);
    }
    const result = await service.calculate({
      identity: response.locals.identity,
      organizationId: String(request.params.organizationId),
      id: String(request.params.applicationId),
      calculation: input.data,
    });
    response.status(201).set("Cache-Control", "private, no-store").json(result);
  };
  const list = async (request: Request, response: Response) => {
    const result = await service.list({
      identity: response.locals.identity,
      organizationId: String(request.params.organizationId),
      id: String(request.params.applicationId),
    });
    response.set("Cache-Control", "private, no-store").json(result);
  };
  return { calculate, list };
};
export default createFinancialMetricsController;
