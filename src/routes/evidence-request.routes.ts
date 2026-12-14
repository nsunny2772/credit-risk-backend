import { Router } from "express";

import createEvidenceRequestController from "@controllers/evidence-request.controller";
import type { AppDatabase } from "@repositories/borrower.repository";
import createEvidenceRequestRepository from "@repositories/evidence-request.repository";
import createEvidenceRequestService from "@services/evidence-request.service";

export const createEvidenceRequestRoutes = (
  database: AppDatabase,
  enabled: boolean,
) => {
  const router = Router();
  const controller = createEvidenceRequestController(
    createEvidenceRequestService(
      createEvidenceRequestRepository(database),
      enabled,
    ),
  );
  router.get("/cases/:caseId/evidence-requests", controller.list);
  router.post("/cases/:caseId/evidence-requests", controller.create);
  return router;
};
