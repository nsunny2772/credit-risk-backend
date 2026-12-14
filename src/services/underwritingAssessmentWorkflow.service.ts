import { START, END, StateGraph, StateSchema } from "@langchain/langgraph";
import { z } from "zod";

import { AssessmentAgentRole as Agent } from "@constants/assessment-tools.constants";
import createUnderwritingAssessmentRepository from "@repositories/underwritingAssessment.repository";
import createApplicationRepository from "@repositories/application.repository";
import createDocumentRepository from "@repositories/document.repository";
import createFinancialMetricsService from "@services/financialMetrics.service";
import createPolicyRetrievalService from "@services/policyRetrieval.service";
import createPolicyEmbeddingProvider from "@services/policyEmbeddingService/provider.service";
import createAssessmentTools from "@services/assessmentTools.service";
import createUnderwritingAgent from "@services/underwritingAgent.service";
import type {
  AssessmentJob,
  UnderwritingAssessmentDependencies,
} from "@src/types/underwriting-assessment.types";
import { throwError } from "@utils/throw-error";

const createUnderwritingAssessmentWorkflow = ({
  database,
  config,
  storage,
}: UnderwritingAssessmentDependencies) => {
  const repository = createUnderwritingAssessmentRepository({ database });
  const applications = createApplicationRepository(database);
  const documents = createDocumentRepository(database);
  const metrics = createFinancialMetricsService({ database, storage });
  const policies = createPolicyRetrievalService({
    database,
    provider: createPolicyEmbeddingProvider({ config }),
  });
  const model = createUnderwritingAgent(config);
  const process = async (payload: AssessmentJob) => {
    if (
      !config.underwritingAssessmentEnabled ||
      !config.underwritingAssessmentModel ||
      !config.s3Region
    )
      throwError(
        503,
        "ASSESSMENT_NOT_CONFIGURED",
        "Assessment model access is not enabled",
      );
    const record = await repository.load(payload);
    const attempt = async (agent: Agent) => {
      const token = await repository.claim({ payload, agent });
      if (!token) return {};
      try {
        const tools = createAssessmentTools({
          database,
          applications,
          documents,
          metrics,
          policies,
          context: {
            identity: { subject: record.requestedBy },
            organizationId: record.organizationId,
            applicationId: record.applicationId,
            policyVersionId: record.policyVersionId,
            assessmentDate: record.assessmentDate,
            agent,
            expectedApplicationRevision: record.applicationRevision,
            metricRunId: record.metricRunId,
          },
        });
        const result = await model.execute({
          agent,
          tools,
          model: record.model,
          assessmentId: record.id,
        });
        await repository.checkpoint({ payload, agent, token, result });
      } catch {
        await repository.checkpoint({
          payload,
          agent,
          token,
          errorCode: "ASSESSMENT_AGENT_FAILED",
        });
      }
      return {};
    };
    const State = new StateSchema({ assessmentId: z.uuid() });
    const graph = new StateGraph(State)
      .addNode("cash_flow", async () => attempt(Agent.CASH_FLOW))
      .addNode("credit_history", async () => attempt(Agent.CREDIT_HISTORY))
      .addNode("debt_capacity", async () => attempt(Agent.DEBT_CAPACITY))
      .addNode("policy_compliance", async () =>
        attempt(Agent.POLICY_COMPLIANCE),
      )
      .addNode("aggregate", async () => {
        await repository.finish(payload);
        return {};
      })
      .addEdge(START, "cash_flow")
      .addEdge(START, "credit_history")
      .addEdge(START, "debt_capacity")
      .addEdge(START, "policy_compliance")
      .addEdge(
        ["cash_flow", "credit_history", "debt_capacity", "policy_compliance"],
        "aggregate",
      )
      .addEdge("aggregate", END)
      .compile();
    await graph.invoke({ assessmentId: record.id }, { recursionLimit: 4 });
    const result = await repository.load(payload);
    return { status: result.status };
  };
  return { process };
};
export default createUnderwritingAssessmentWorkflow;
