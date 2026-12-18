import type { AppDatabase } from "@repositories/borrower.repository";
import { LOCAL_OPERATOR } from "@constants/operator.constants";
import type { DatabaseSession } from "@src/types/database.types";
import type { Identity } from "@models/underwriting.model";
import { AppError } from "@utils/app-error";

const operator: Identity = { subject: LOCAL_OPERATOR };

export interface SessionInput<T> {
  run: (db: DatabaseSession, actor: Identity) => Promise<T>;
}

const createSessionService = (database: AppDatabase) => {
  const run = async <T>({ run: execute }: SessionInput<T>) => {
    if (!database.configured || !database.transaction)
      throw new AppError(
        503,
        "DATABASE_UNAVAILABLE",
        "Application data is unavailable",
      );
    return database.transaction(async (db) => execute(db, operator));
  };
  return { run };
};
export default createSessionService;
