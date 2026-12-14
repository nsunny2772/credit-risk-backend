import { Router } from "express";

import createWorkbenchController from "@controllers/workbench.controller";
import createBorrowerRepository, {
  type AppDatabase,
} from "@repositories/borrower.repository";
import createWorkbenchRepository from "@repositories/workbench.repository";
import createWorkbenchService from "@services/workbench.service";

export const createWorkbenchRoutes = (database: AppDatabase) => {
  const router = Router();
  const controller = createWorkbenchController(
    createWorkbenchService(
      createWorkbenchRepository(database),
      createBorrowerRepository(database).policies,
    ),
  );
  router.get("/portfolio", controller.portfolio);
  router.get("/review-queue", controller.queue);
  router.get("/activity", controller.activity);
  router.get("/cases/:caseId/activity", controller.caseActivity);
  router.get(
    "/cases/:caseId/investigation-events/:sequence",
    controller.investigationEvent,
  );
  router.get("/policies/configuration", controller.policyConfiguration);
  return router;
};
