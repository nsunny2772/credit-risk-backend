import type {
  DeepPartial,
  FindOneOptions,
  FindManyOptions,
  EntityManager,
  EntityTarget,
  ObjectLiteral,
} from "typeorm";

import type { Database, HealthDatabase } from "@connection/database";

export type DocumentDatabase = HealthDatabase &
  Partial<Pick<Database, "transaction">>;

export interface SaveDocumentEntityInput<Entity extends ObjectLiteral> {
  manager: EntityManager;
  entity: EntityTarget<Entity>;
  data: DeepPartial<Entity>;
}

export interface FindDocumentEntityInput<Entity extends ObjectLiteral> {
  manager: EntityManager;
  entity: EntityTarget<Entity>;
  options: FindOneOptions<Entity>;
}

export interface FindDocumentEntitiesInput<Entity extends ObjectLiteral> {
  manager: EntityManager;
  entity: EntityTarget<Entity>;
  options: FindManyOptions<Entity>;
}
