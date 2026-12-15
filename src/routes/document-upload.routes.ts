import { Router } from "express";
import { z } from "zod";

import createDocumentProgressController from "@controllers/document-progress.controller";
import createDocumentProgressService from "@services/documentService/documentProgress.service";
import createPolicyMetadataService from "@services/documentService/policyMetadata.service";
import createMetadataController from "@controllers/policy-metadata.controller";
import createCostLimit from "@middlewares/cost-limit";
import createBorrowerExtractionController from "@controllers/borrower-extraction.controller";
import createBorrowerExtractionRepository from "@repositories/borrowerExtraction.repository";
import createBorrowerExtractionApi from "@services/documentService/borrowerExtractionApi.service";
import createPolicyEmbeddingController from "@controllers/policy-embedding.controller";
import createPolicyEmbeddingApiService from "@services/policyEmbeddingService/api.service";
import createPolicyEmbeddingProvider from "@services/policyEmbeddingService/provider.service";
import createPolicyEmbeddingRepository from "@repositories/policyEmbedding.repository";
import createPolicyChunkRequestService from "@services/documentService/policyChunkRequest.service";
import createPolicyChunkController from "@controllers/policy-chunk.controller";
import createPolicyChunkRepository from "@repositories/policyChunk.repository";
import createExtractionRepository from "@repositories/extraction.repository";
import createPolicyExtractionController from "@controllers/policy-extraction.controller";
import createDocumentUploadController from "@controllers/document-upload.controller";
import createProcessingRepository from "@repositories/processing.repository";
import createJobProducer from "@src/queues/background.queue";
import type { DocumentRoutesInput } from "@src/types/routes.types";
import createDocumentRepository from "@repositories/document.repository";
import createDocumentService from "@services/documentService/document.service";
import createUploadService from "@services/uploadService/uploadFiles.service";
import createS3Storage from "@services/s3-storage.service";
import { AppError } from "@utils/app-error";
import { createLogger } from "@utils/logger";

export const createDocumentUploadRoutes = ({
  database,
  config,
  storage = createS3Storage({ config }),
  producer = createJobProducer({ config }),
  events,
}: DocumentRoutesInput) => {
  const router = Router({ mergeParams: true });
  const costLimit = createCostLimit(config);
  const progress = createDocumentProgressService({
    database,
    logger: createLogger(config.logLevel),
    publish: events?.publish,
  });
  const repository = createDocumentRepository(database);
  const documentService = createDocumentService({
    repository,
    storage,
    extractions: createExtractionRepository({ database }),
  });
  const extractionController =
    createPolicyExtractionController(documentService);
  const controller = createDocumentUploadController({
    uploadService: createUploadService({
      repository,
      storage,
      producer,
      processingRepository: createProcessingRepository({ database }),
      progress,
    }),
    documentService,
  });
  const progressController = createDocumentProgressController({
    progress,
    events,
  });
  router.param("documentId", (_request, _response, next, id: string) => {
    if (!z.string().uuid().safeParse(id).success)
      return next(new AppError(400, "INVALID_ID", "Invalid document ID"));
    next();
  });
  router.get("/capabilities", controller.capabilities);
  router.get("/", controller.list);
  router.get("/:documentId/status", progressController.status);
  router.get("/:documentId/events", progressController.stream);
  router.post("/", controller.reserve);
  router.use("/:documentId", controller.activeWrite);
  router.delete("/:documentId", controller.remove);
  router.post("/:documentId/complete", costLimit, controller.complete);
  router.get("/:documentId/download", controller.download);
  const chunks = createPolicyChunkRepository({ database });
  const chunkController = createPolicyChunkController({
    repository: chunks,
    requests: createPolicyChunkRequestService({
      config,
      repository: chunks,
      processing: createProcessingRepository({ database }),
      producer,
    }),
  });
  const embeddingController = createPolicyEmbeddingController(
    createPolicyEmbeddingApiService({
      repository: createPolicyEmbeddingRepository({ database }),
      provider: createPolicyEmbeddingProvider({ config }),
      producer,
    }),
  );
  const borrowerController = createBorrowerExtractionController(
    createBorrowerExtractionApi({
      repository: createBorrowerExtractionRepository({ database }),
      producer,
      storage,
    }),
  );
  router.post(
    "/:documentId/borrower-extraction",
    costLimit,
    borrowerController.request,
  );
  router.get("/:documentId/borrower-extraction", borrowerController.inspect);
  const metadata = createMetadataController(
    createPolicyMetadataService({
      config,
      database,
      storage,
      producer,
      progress,
    }),
  );
  router.get("/:documentId/metadata", metadata.inspect);
  router.post("/:documentId/metadata/retry", costLimit, metadata.retry);
  router.post("/:documentId/metadata/review", metadata.review);
  router.post("/:documentId/chunks/accept", embeddingController.accept);
  router.post(
    "/:documentId/embeddings",
    costLimit,
    embeddingController.request,
  );
  router.get("/:documentId/embeddings", embeddingController.inspect);
  router.post("/:documentId/chunks", chunkController.request);
  router.get("/:documentId/chunks", chunkController.list);
  router.get("/:documentId/extraction", extractionController.inspect);
  router.get("/:documentId/extraction/raw", extractionController.rawDownload);
  return router;
};
