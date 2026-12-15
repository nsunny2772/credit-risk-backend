import type { Config } from "@config";
import type { AppDatabase } from "@repositories/borrower.repository";
import type { DocumentEventsService } from "@src/types/document-progress.types";
import type { ObjectStorageService } from "@src/types/storage.types";
import type { JobProducer } from "@src/types/job.types";

export interface RoutesInput {
  database: AppDatabase;
  config?: Config;
  producer?: JobProducer;
  events?: DocumentEventsService;
}
export interface UnderwritingRoutesInput extends RoutesInput {
  config: Config;
  storage?: ObjectStorageService;
}
export interface DocumentRoutesInput extends RoutesInput {
  config: Config;
  storage?: ObjectStorageService;
}
