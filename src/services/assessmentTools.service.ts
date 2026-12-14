import { z } from "zod";

import {
  AssessmentAgentRole,
  AssessmentToolName as Tool,
  ASSESSMENT_TOOL_LIMIT,
  ASSESSMENT_TOOL_PERMISSIONS,
} from "@constants/assessment-tools.constants";
import { DocumentType } from "@models/document.model";
import createAssessmentToolAuditRepository from "@repositories/assessmentToolAudit.repository";
import type {
  AssessmentToolsDependencies,
  AssessmentToolCall,
  AssessmentToolResult,
} from "@src/types/assessment-tools.types";
import type { PolicyPassage } from "@src/types/policy-retrieval.types";
import { AppError } from "@utils/app-error";

const contextSchema = z
  .object({
    identity: z.object({ subject: z.string().min(1) }),
    organizationId: z.uuid(),
    applicationId: z.uuid(),
    policyVersionId: z.uuid(),
    assessmentDate: z.iso.date(),
    agent: z.enum(AssessmentAgentRole),
    expectedApplicationRevision: z.number().int().positive().optional(),
    metricRunId: z.uuid().nullable().optional(),
  })
  .strict();
const noArguments = z.object({}).strict();
const createAssessmentTools = ({
  context: suppliedContext,
  database,
  applications,
  documents,
  metrics,
  policies,
}: AssessmentToolsDependencies) => {
  const context = contextSchema.parse(suppliedContext);
  const selection = {
    identity: context.identity,
    organizationId: context.organizationId,
    id: context.applicationId,
  };
  const audit = createAssessmentToolAuditRepository({ database });
  const citations = new Map<string, PolicyPassage>();
  const permissions = ASSESSMENT_TOOL_PERMISSIONS[context.agent];
  let calls = 0;
  const invoke = async ({
    name,
    arguments: args,
  }: AssessmentToolCall): Promise<AssessmentToolResult> => {
    calls += 1;
    const call = calls;
    if (calls > ASSESSMENT_TOOL_LIMIT)
      return { status: "error", code: "TOOL_BUDGET_EXHAUSTED" };
    if (!permissions.includes(name))
      return { status: "error", code: "TOOL_NOT_ALLOWED" };
    await audit.record({ context, name, outcome: "requested", call });
    try {
      const application = await applications.find(selection);
      if (
        context.expectedApplicationRevision !== undefined &&
        application.revision !== context.expectedApplicationRevision
      )
        throw new AppError(
          409,
          "APPLICATION_CHANGED",
          "Application revision changed during assessment",
        );
      let data: unknown;
      switch (name) {
        case Tool.APPLICATION:
          noArguments.parse(args);
          data = application;
          break;
        case Tool.METRICS: {
          noArguments.parse(args);
          const result = await metrics.list(selection);
          const current = result.runs.find(
            (run) =>
              run.applicationRevision === application.revision &&
              (context.metricRunId === undefined ||
                run.id === context.metricRunId),
          );
          data = current
            ? {
                ...current.result,
                runId: current.id,
                applicationRevision: current.applicationRevision,
                inputs: current.inputs.inputs,
                verifiedBy: current.verifiedBy,
                createdAt: current.createdAt,
              }
            : {
                status: "not_available",
                reason:
                  "No verified metric snapshot for the current application revision",
              };
          break;
        }
        case Tool.EVIDENCE: {
          const input = z
            .object({ after: z.uuid().optional() })
            .strict()
            .parse(args);
          const result = await documents.list({
            identity: context.identity,
            organizationId: context.organizationId,
            applicationId: context.applicationId,
            type: DocumentType.BORROWER,
            after: input.after,
          });
          data = {
            documents: result.documents.map((document) => ({
              id: document.id,
              documentType: document.documentType,
              mediaType: document.mediaType,
              sha256: document.sha256,
              uploadStatus: document.status,
            })),
            nextCursor: result.nextCursor,
            limitation:
              "Document presence does not establish financial values, completeness or verified credit history",
          };
          break;
        }
        case Tool.POLICY_SEARCH: {
          const input = z
            .object({ query: z.string().trim().min(1).max(2000) })
            .strict()
            .parse(args);
          const result = await policies.search({
            ...selection,
            policyVersionId: context.policyVersionId,
            productCode: application.productCode,
            assessmentDate: context.assessmentDate,
            query: input.query,
            topK: 5,
          });
          for (const passage of result.passages)
            citations.set(passage.chunkId, passage);
          data = result;
          break;
        }
        case Tool.POLICY_SOURCE: {
          const input = z.object({ chunkId: z.uuid() }).strict().parse(args);
          const passage = citations.get(input.chunkId);
          data = passage ?? {
            status: "not_available",
            reason:
              "Only policy chunks retrieved in this scoped tool session can be opened",
          };
          break;
        }
      }
      await audit.record({ context, name, outcome: "succeeded", call });
      return { status: "ok", data };
    } catch (error) {
      await audit.record({ context, name, outcome: "failed", call });
      return {
        status: "error",
        code:
          error instanceof AppError
            ? error.code
            : error instanceof z.ZodError
              ? "INVALID_TOOL_ARGUMENTS"
              : "TOOL_UNAVAILABLE",
      };
    }
  };
  const getPolicySources = () => [...citations.values()];
  return { invoke, permissions, getPolicySources };
};
export default createAssessmentTools;
