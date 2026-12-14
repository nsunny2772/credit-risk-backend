import { Router } from "express";

import createAssessmentController from "@controllers/assessment.controller";
import createAssessmentRepository from "@repositories/assessment.repository";
import type { AppDatabase } from "@repositories/borrower.repository";
import createAssessmentService from "@services/assessment.service";

export const createAssessmentRoutes = (database: AppDatabase) => {
  const router = Router();
  const controller = createAssessmentController(
    createAssessmentService(createAssessmentRepository(database)),
  );
  router.get("/cases/:caseId/assessments", controller.list);
  router.get("/cases/:caseId/assessments/:assessmentId", controller.find);
  router.post("/cases/:caseId/assessments", controller.create);
  return router;
};
