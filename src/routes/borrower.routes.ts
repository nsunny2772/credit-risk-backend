import { Router } from "express";

import createBorrowerController from "@controllers/borrower.controller";
import createBorrowerRepository, {
  type AppDatabase,
} from "@repositories/borrower.repository";
import createBorrowerService from "@services/borrower.service";

export const createBorrowerRoutes = (database: AppDatabase) => {
  const router = Router();
  const controller = createBorrowerController(
    createBorrowerService(createBorrowerRepository(database)),
  );
  router.get("/borrowers", controller.list);
  router.get("/borrowers/:borrowerId", controller.borrower);
  router.get("/cases/:caseId", controller.reviewCase);
  router.get("/cases/:caseId/evidence", controller.evidence);
  router.get("/policies", controller.policies);
  return router;
};
