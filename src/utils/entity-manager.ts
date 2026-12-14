import type { DatabaseSession } from "@src/types/database.types";
import { throwError } from "@utils/throw-error";

export const requireEntityManager = ({ manager }: DatabaseSession) => {
  if (!manager)
    throwError(
      503,
      "DATABASE_UNAVAILABLE",
      "A transaction-scoped entity manager is required",
    );
  return manager;
};
