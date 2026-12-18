import type { EntityManager, ObjectLiteral } from "typeorm";

import { DOCUMENT_ERRORS } from "@constants/document-errors.constants";

import type {
  DocumentDatabase,
  FindDocumentEntityInput,
  FindDocumentEntitiesInput,
  SaveDocumentEntityInput,
} from "@src/types/document-repository.types";
import { throwError } from "@utils/throw-error";

const createDocumentRepository = (database: DocumentDatabase) => {
  const transaction = async <Result>(
    run: (manager: EntityManager) => Promise<Result>,
  ) => {
    if (!database.transaction) {
      const { code, message } = DOCUMENT_ERRORS.DATABASE_NOT_CONFIGURED;
      throwError(503, code, message);
    }
    const result = await database.transaction(async ({ manager }) => {
      if (!manager) {
        const { code, message } = DOCUMENT_ERRORS.DATABASE_UNAVAILABLE;
        throwError(503, code, message);
      }
      const value = await run(manager);
      return value;
    });
    return result;
  };

  const save = async <Entity extends ObjectLiteral>({
    manager,
    entity,
    data,
  }: SaveDocumentEntityInput<Entity>): Promise<Entity> => {
    const repository = manager.getRepository(entity);
    const result = await repository.save(repository.create(data));
    return result;
  };

  const findOne = async <Entity extends ObjectLiteral>({
    manager,
    entity,
    options,
  }: FindDocumentEntityInput<Entity>): Promise<Entity | null> => {
    const result = await manager.getRepository(entity).findOne(options);
    return result;
  };

  const find = async <Entity extends ObjectLiteral>({
    manager,
    entity,
    options,
  }: FindDocumentEntitiesInput<Entity>): Promise<Entity[]> => {
    const result = await manager.getRepository(entity).find(options);
    return result;
  };

  return {
    find,
    findOne,
    save,
    transaction,
    available: database.configured && Boolean(database.transaction),
  };
};

export type DocumentRepository = ReturnType<typeof createDocumentRepository>;
export default createDocumentRepository;
