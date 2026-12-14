import type { Config } from "@config";
import type { AppDatabase } from "@repositories/borrower.repository";
import type { VerifyIdentity } from "@services/identity.service";
import type { ObjectStorageService } from "@src/types/storage.types";
import type { JobProducer } from "@src/types/job.types";

export interface RoutesInput {
  database: AppDatabase;
  config?: Config;
  producer?: JobProducer;
}
export interface UnderwritingRoutesInput extends RoutesInput {
  config: Config;
  verify?: VerifyIdentity;
  storage?: ObjectStorageService;
}
export interface DocumentRoutesInput extends RoutesInput {
  config: Config;
  storage?: ObjectStorageService;
}
