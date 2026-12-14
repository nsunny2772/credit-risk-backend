import createTenantService from "@services/tenant.service";
import { recordAuditEvent } from "@repositories/audit.repository";
import type {
  AssessmentToolAuditInput,
  AssessmentToolAuditDependencies,
} from "@src/types/assessment-tools.types";

const createAssessmentToolAuditRepository = ({
  database,
}: AssessmentToolAuditDependencies) => {
  const tenants = createTenantService(database);
  const record = async ({
    context,
    name,
    outcome,
    call,
  }: AssessmentToolAuditInput) => {
    await tenants.authorized({
      identity: context.identity,
      organizationId: context.organizationId,
      allowed: ["owner", "admin", "analyst", "reviewer"],
      run: async (db, actor) => {
        await recordAuditEvent({
          db,
          actor,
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
