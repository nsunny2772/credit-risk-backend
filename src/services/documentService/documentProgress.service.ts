import createDocumentProgressRepository from "@repositories/documentProgress.repository";
import type {
  DocumentProgressDependencies,
  DocumentProgressService,
  DocumentProgressUpdateInput,
} from "@src/types/document-progress.types";

const createDocumentProgressService = ({
  database,
  logger,
  publish,
}: DocumentProgressDependencies): DocumentProgressService => {
  const repository = createDocumentProgressRepository({ database });
  const update = async (input: DocumentProgressUpdateInput) => {
    try {
      const snapshot = await repository.record(input);
      if (!snapshot) return null;
      if (publish) {
        try {
          await publish({
            organizationId: input.payload.tenantId,
            event: snapshot,
          });
        } catch {
          logger?.warn("document_progress", {
            documentId: input.payload.documentId,
            operation: "publish",
            status: "failed",
          });
        }
      }
      return snapshot;
    } catch {
      logger?.warn("document_progress", {
        documentId: input.payload.documentId,
        operation: "persist",
        status: "failed",
      });
      return null;
    }
  };
  const status = (input: Parameters<DocumentProgressService["status"]>[0]) =>
    repository.snapshot(input);
  return { update, status };
};
export default createDocumentProgressService;
