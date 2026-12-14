import { raw, Router } from "express";

import createStatementDocumentController from "@controllers/statement-document.controller";
import type { AppDatabase } from "@repositories/borrower.repository";
import createStatementDocumentRepository from "@repositories/statement-document.repository";
import createStatementDocumentService from "@services/statement-document.service";

export const createStatementDocumentRoutes = (
  database: AppDatabase,
  enabled: boolean,
) => {
  const router = Router();
  const controller = createStatementDocumentController(
    createStatementDocumentService(
      createStatementDocumentRepository(database),
      enabled,
    ),
  );
  router.get(
    "/cases/:caseId/evidence-requests/:requestId/documents",
    controller.list,
  );
  router.post(
    "/cases/:caseId/evidence-requests/:requestId/documents",
    raw({ type: "image/png", limit: "3mb", inflate: false }),
    controller.create,
  );
  router.get(
    "/cases/:caseId/documents/:documentId/content",
    controller.content,
  );
  return router;
};
