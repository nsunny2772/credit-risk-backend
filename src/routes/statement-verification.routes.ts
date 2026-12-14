import { Router } from "express";

import createStatementVerificationController from "@controllers/statement-verification.controller";
import type { AppDatabase } from "@repositories/borrower.repository";
import createStatementVerificationRepository from "@repositories/statement-verification.repository";
import createStatementVerificationService from "@services/statement-verification.service";

export const createStatementVerificationRoutes = (
  database: AppDatabase,
  enabled: boolean,
) => {
  const router = Router();
  const controller = createStatementVerificationController(
    createStatementVerificationService(
      createStatementVerificationRepository(database),
      enabled,
    ),
  );
  router.get(
    "/cases/:caseId/documents/:documentId/verifications",
    controller.list,
  );
  router.post(
    "/cases/:caseId/documents/:documentId/verifications",
    controller.create,
  );
  return router;
};
