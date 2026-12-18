import { Router } from "express";

import createDocumentController from "@controllers/document.controller";
import type { AppDatabase } from "@repositories/borrower.repository";
import createDocumentRepository from "@repositories/document.repository";
import createDocumentService from "@services/document.service";
import createPolicyDocumentService from "@services/policy-document.service";
import createPolicyStorage from "@services/policy-storage.service";

const createDocumentRoutes = (
  database: AppDatabase,
  bucket: string,
  region: string,
  redisUrl: string,
) => {
  const router = Router();
  const policyService = createPolicyDocumentService(
    createDocumentRepository(database),
    createPolicyStorage(bucket, region),
    redisUrl,
  );
  const controller = createDocumentController(
    createDocumentService(policyService),
  );
  router.get("/documents/:type", controller.listDocuments);
  router.post("/documents/:type", controller.uploadDocument);
  router.post(
    "/documents/:type/:documentId/complete",
    controller.completeDocumentUpload,
  );
  router.post("/documents/:type/:documentId/retry", controller.retryDocument);
  return router;
};

export default createDocumentRoutes;
