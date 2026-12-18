import createSessionService from "@services/session.service";
import type {
  OperationsDependencies,
  OperationsInput,
} from "@src/types/operations.types";
import { throwError } from "@utils/throw-error";

const createOperationsService = ({
  database,
  producer,
}: OperationsDependencies) => {
  const sessions = createSessionService(database);
  const inspect = async ({ state }: OperationsInput) => {
    const result = await sessions.run({
      run: async () => {
        if (!producer?.inspect)
          throwError(
            503,
            "QUEUE_NOT_CONFIGURED",
            "Background queue inspection is unavailable",
          );
        const jobs = await producer.inspect({ state });
        return jobs;
      },
    });
    return result;
  };
  return { inspect };
};
export default createOperationsService;
