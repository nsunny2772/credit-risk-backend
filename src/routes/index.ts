import { Router } from "express";

import { createDependencyHealthRoutes } from "@routes/dependency-health.routes";
import { loadConfig } from "@config";
import type { RoutesInput } from "@src/types/routes.types";
import { createUnderwritingRoutes } from "@routes/underwriting.routes";
import { createAssessmentRoutes } from "@routes/assessment.routes";
import { createBorrowerRoutes } from "@routes/borrower.routes";
import { createEvidenceRequestRoutes } from "@routes/evidence-request.routes";
import { createStatementDocumentRoutes } from "@routes/statement-document.routes";
import { createStatementVerificationRoutes } from "@routes/statement-verification.routes";
import { createWorkbenchRoutes } from "@routes/workbench.routes";
import { createHealthRoutes } from "@routes/health.routes";
import { createInvestigationRoutes } from "@routes/investigation.routes";

export const createRoutes = ({
  database,
  config = loadConfig(),
  producer,
}: RoutesInput) => {
  const router = Router();
  router.use("/health", createHealthRoutes(database));
  router.use(
    "/health/dependencies",
    createDependencyHealthRoutes({ database, producer }),
  );
  router.get("/api/platform", (_request, response) =>
    response.json({
      mode: config.applicationMode,
      authentication: config.localWorkspaceEnabled
        ? "local_operator"
        : config.authIssuer && config.authJwksUrl
          ? "configured"
          : "not_configured",
      retrieval: "pgvector",
    }),
  );
  if (config.applicationMode === "underwriting") {
    router.use(
      "/api/underwriting",
      createUnderwritingRoutes({ database, config, producer }),
    );
    return router;
  }
  router.use("/api", createBorrowerRoutes(database));
  router.use("/api", createAssessmentRoutes(database));
  router.use("/api", createInvestigationRoutes(database, config));
  router.use(
    "/api",
    createEvidenceRequestRoutes(database, config.evidenceEnabled),
  );
  router.use(
    "/api",
    createStatementDocumentRoutes(database, config.evidenceEnabled),
  );
  router.use(
    "/api",
    createStatementVerificationRoutes(database, config.evidenceEnabled),
  );
  router.use("/api", createWorkbenchRoutes(database));
  return router;
};
