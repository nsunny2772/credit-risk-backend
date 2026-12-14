import { Router } from "express";
import { z } from "zod";

import createCostLimit from "@middlewares/cost-limit";
import createOperationsService from "@services/operations.service";
import createOperationsController from "@controllers/operations.controller";
import createReportService from "@services/report.service";
import createReportController from "@controllers/report.controller";
import createReviewService from "@services/review.service";
import createReviewController from "@controllers/review.controller";
import createPolicyRulesService from "@services/policyRules.service";
import createPolicyRulesController from "@controllers/policy-rules.controller";
import createUnderwritingAssessmentService from "@services/underwritingAssessment.service";
import createUnderwritingAssessmentController from "@controllers/underwriting-assessment.controller";
import createFinancialMetricsService from "@services/financialMetrics.service";
import createFinancialMetricsController from "@controllers/financial-metrics.controller";
import createS3Storage from "@services/s3-storage.service";
import createPolicyRagService from "@services/policyRag.service";
import createPolicyAnswerProvider from "@services/policyAnswer.service";
import createPolicyRetrievalController from "@controllers/policy-retrieval.controller";
import createPolicyRetrievalService from "@services/policyRetrieval.service";
import createPolicyEmbeddingProvider from "@services/policyEmbeddingService/provider.service";
import createApplicationController from "@controllers/application.controller";
import createApplicationRepository from "@repositories/application.repository";
import createTenantPolicyRepository from "@repositories/tenant-policy.repository";
import createEmbeddingService from "@services/embedding.service";
import createLocalWorkspaceService from "@services/localWorkspace.service";
import createIdentityService from "@services/identity.service";
import type { UnderwritingRoutesInput } from "@src/types/routes.types";
import { createDocumentUploadRoutes } from "@routes/document-upload.routes";
import { AppError } from "@utils/app-error";

export const createUnderwritingRoutes = ({
  database,
  config,
  verify = createIdentityService(config),
  storage = createS3Storage({ config }),
  producer,
}: UnderwritingRoutesInput) => {
  const router = Router();
  const costLimit = createCostLimit(config);
  const controller = createApplicationController(
    createApplicationRepository(database),
  );
  const local = createLocalWorkspaceService({
    config,
    repository: createApplicationRepository(database),
  });
  if (config.localWorkspaceEnabled) {
    router.use(local.guard);
    router.get("/workspace", local.describe);
    router.use("/organizations/:organizationId", local.restrictWorkspace);
  } else {
    router.use(async (request, response, next) => {
      response.locals.identity = await verify(request.header("Authorization"));
      next();
    });
  }
  router.param("organizationId", (request, _response, next, id: string) => {
    if (!z.string().uuid().safeParse(id).success)
      return next(new AppError(400, "INVALID_ID", "Invalid organization ID"));
    void request;
    next();
  });
  router.param("applicationId", (_request, _response, next, id: string) => {
    if (!z.string().uuid().safeParse(id).success)
      return next(new AppError(400, "INVALID_ID", "Invalid application ID"));
    next();
  });
  if (!config.localWorkspaceEnabled) {
    router.get("/organizations", controller.organizations);
    router.post("/organizations", controller.createOrganization);
  }
  router.get("/organizations/:organizationId/applications", controller.list);
  router.post("/organizations/:organizationId/applications", controller.create);
  router.get(
    "/organizations/:organizationId/applications/:applicationId",
    controller.find,
  );
  router.patch(
    "/organizations/:organizationId/applications/:applicationId/status",
    controller.transition,
  );
  const operations = createOperationsController(
    createOperationsService({ database, producer }),
  );
  router.get(
    "/organizations/:organizationId/operations/jobs",
    operations.inspect,
  );
  const reports = createReportController(
    createReportService({ database, storage }),
  );
  router.post(
    "/organizations/:organizationId/applications/:applicationId/assessments/:assessmentId/reports",
    reports.create,
  );
  router.get(
    "/organizations/:organizationId/applications/:applicationId/assessments/:assessmentId/reports",
    reports.list,
  );
  router.get(
    "/organizations/:organizationId/applications/:applicationId/assessments/:assessmentId/reports/:reportId/download",
    reports.download,
  );
  const review = createReviewController(createReviewService({ database }));
  router.get(
    "/organizations/:organizationId/applications/:applicationId/assessments/:assessmentId/review",
    review.read,
  );
  router.get(
    "/organizations/:organizationId/applications/:applicationId/assessments/:assessmentId/review/events",
    review.history,
  );
  router.post(
    "/organizations/:organizationId/applications/:applicationId/assessments/:assessmentId/review/actions",
    review.act,
  );
  const rules = createPolicyRulesController(
    createPolicyRulesService({ database }),
  );
  router.post(
    "/organizations/:organizationId/policy-versions/:policyVersionId/transition",
    rules.transitionPolicy,
  );
  router.get(
    "/organizations/:organizationId/policy-versions/:policyVersionId/rule-sets",
    rules.list,
  );
  router.post(
    "/organizations/:organizationId/policy-versions/:policyVersionId/rule-sets",
    rules.create,
  );
  router.post(
    "/organizations/:organizationId/policy-versions/:policyVersionId/rule-sets/:ruleSetId/transition",
    rules.transition,
  );
  router.post(
    "/organizations/:organizationId/applications/:applicationId/assessments/:assessmentId/rule-evaluations",
    rules.evaluate,
  );
  router.get(
    "/organizations/:organizationId/applications/:applicationId/assessments/:assessmentId/rule-evaluations",
    rules.evaluations,
  );
  const assessments = createUnderwritingAssessmentController(
    createUnderwritingAssessmentService({
      database,
      config,
      storage,
      producer,
    }),
  );
  router.post(
    "/organizations/:organizationId/applications/:applicationId/assessments",
    costLimit,
    assessments.start,
  );
  router.get(
    "/organizations/:organizationId/applications/:applicationId/assessments",
    assessments.list,
  );
  router.get(
    "/organizations/:organizationId/applications/:applicationId/assessments/:assessmentId",
    assessments.find,
  );
  router.post(
    "/organizations/:organizationId/applications/:applicationId/assessments/:assessmentId/retry",
    costLimit,
    assessments.retry,
  );
  const metrics = createFinancialMetricsController(
    createFinancialMetricsService({
      database,
      storage: storage ?? createS3Storage({ config }),
    }),
  );
  router.get(
    "/organizations/:organizationId/applications/:applicationId/metrics",
    metrics.list,
  );
  router.post(
    "/organizations/:organizationId/applications/:applicationId/metrics",
    metrics.calculate,
  );
  const retrievalService = createPolicyRetrievalService({
    database,
    provider: createPolicyEmbeddingProvider({ config }),
  });
  const retrieval = createPolicyRetrievalController({
    service: retrievalService,
    rag: createPolicyRagService({
      retrieval: retrievalService,
      provider: createPolicyAnswerProvider({ config }),
    }),
  });
  router.post(
    "/organizations/:organizationId/policies/retrieve",
    retrieval.search,
  );
  router.post(
    "/organizations/:organizationId/policies/answer",
    costLimit,
    retrieval.answer,
  );
  const policies = createTenantPolicyRepository(
    database,
    createEmbeddingService(config),
  );
  router.post(
    "/organizations/:organizationId/policies/search",
    async (request, response) => {
      const input = z
        .object({
          query: z.string().trim().min(1).max(500),
          productCode: z.string().trim().min(1).max(100),
          assessmentDate: z.string().date(),
          policyVersionId: z.string().uuid().optional(),
        })
        .strict()
        .safeParse(request.body);
      if (!input.success)
        throw new AppError(
          400,
          "INVALID_SEARCH",
          "Provide a query, loan product and assessment date",
        );
      const { query, productCode, assessmentDate, policyVersionId } =
        input.data;
      response.json({
        passages: await policies.search(
          response.locals.identity,
          String(request.params.organizationId),
          query,
          productCode,
          assessmentDate,
          policyVersionId,
        ),
      });
    },
  );
  router.use(
    "/organizations/:organizationId/documents",
    createDocumentUploadRoutes({ database, config, storage, producer }),
  );
  return router;
};
