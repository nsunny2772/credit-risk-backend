import { Router } from "express";

import type { Config } from "@config";
import createInvestigationController from "@controllers/investigation.controller";
import createBorrowerRepository, {
  type AppDatabase,
} from "@repositories/borrower.repository";
import createInvestigationRepository from "@repositories/investigation.repository";
import createPolicyRepository from "@repositories/policy.repository";
import createCashFlowAgent from "@services/cash-flow-agent.service";
import createGrokService from "@services/grok.service";
import createInvestigationService from "@services/investigation.service";
import createRepaymentAgent from "@services/repayment-agent.service";
import { AppError } from "@utils/app-error";

export const createInvestigationRoutes = (
  database: AppDatabase,
  config: Config,
) => {
  const router = Router();
  const repository = createInvestigationRepository(database);
  const borrowers = createBorrowerRepository(database);
  const controller = createInvestigationController(
    createInvestigationService(
      repository,
      async (name, run, question) => {
        const model = createGrokService({
          apiKey: config.grokApiKey,
          model: config.grokModel,
        });
        const agent =
          name === "repayment"
            ? createRepaymentAgent(model)
            : createCashFlowAgent(model);
        return agent.run(
          {
            caseId: run.caseId,
            authorize: repository.authorize,
            loadWorkspace: async (caseId) => {
              const workspace = await borrowers.workspace(caseId, true);
              if (!workspace)
                throw new AppError(404, "NOT_FOUND", "Case not found");
              return { ...workspace, ...run.inputs };
            },
            policies: createPolicyRepository(database),
          },
          question,
        );
      },
      config,
    ),
  );
  router.get("/investigations/capabilities", controller.capabilities);
  router.get("/cases/:caseId/investigations", controller.latest);
  router.get("/cases/:caseId/investigations/:runId", controller.find);
  router.post("/cases/:caseId/investigations", controller.create);
  router.post("/cases/:caseId/investigations/:runId/retry", controller.retry);
  return router;
};
