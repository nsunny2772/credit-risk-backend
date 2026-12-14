import createTenantService from "@services/tenant.service";
import type {
  OperationsDependencies,
  OperationsInput,
} from "@src/types/operations.types";
import { throwError } from "@utils/throw-error";

const createOperationsService = ({
  database,
  producer,
}: OperationsDependencies) => {
  const sessions = createTenantService(database);
  const inspect = async ({
    identity,
    organizationId,
    state,
  }: OperationsInput) => {
    const result = await sessions.authorized({
      identity,
      organizationId,
      allowed: ["owner", "admin"],
      run: async () => {
        if (!producer?.inspect)
          throwError(
            503,
            "QUEUE_NOT_CONFIGURED",
            "Background queue inspection is unavailable",
          );
        const jobs = await producer.inspect({ organizationId, state });
        return jobs;
      },
    });
    return result;
  };
  return { inspect };
};
export default createOperationsService;
