import type { Config } from "@config";
import type { AppDatabase } from "@repositories/borrower.repository";

export interface RoutesInput {
  database: AppDatabase;
  config?: Config;
}
