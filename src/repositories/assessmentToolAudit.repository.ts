import createSessionService from "@services/session.service";
import { recordAuditEvent } from "@repositories/audit.repository";
import type {
  AssessmentToolAuditInput,
  AssessmentToolAuditDependencies,
} from "@src/types/assessment-tools.types";

const createAssessmentToolAuditRepository = ({
  database,
}: AssessmentToolAuditDependencies) => {
  const sessions = createSessionService(database);
  const record = async ({
    context,
    name,
    outcome,
    call,
  }: AssessmentToolAuditInput) => {
    await sessions.run({
      run: async (db) => {
        await recordAuditEvent({
          db,
          actor: context.identity,
          action: "assessment.tool",
          resourceId: context.applicationId,
          details: {
            name,
            outcome,
            call,
            agent: context.agent,
            policyVersionId: context.policyVersionId,
          },
        });
      },
    });
  };
  return { record };
};
export default createAssessmentToolAuditRepository;
