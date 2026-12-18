import type { Request, Response } from "express";

import type { DocumentService } from "@services/document.service";

const createDocumentController = (service: DocumentService) => {
  const listDocuments = async (
    request: Request<{ type: string }>,
    response: Response,
  ) => {
    const documents = await service.listDocuments(request.params.type);
    response.json({ documents });
  };
  const uploadDocument = async (
    request: Request<{ type: string }>,
    response: Response,
  ) => {
    const result = await service.uploadDocument({
      type: request.params.type,
      metadata: request.body,
    });
    response.status(201).json(result);
  };
  const completeDocumentUpload = async (
    request: Request<{ type: string; documentId: string }>,
    response: Response,
  ) => {
    const result = await service.completeDocumentUpload({
      type: request.params.type,
      documentId: request.params.documentId,
    });
    response.status(200).json(result);
  };
  const retryDocument = async (
    request: Request<{ type: string; documentId: string }>,
    response: Response,
  ) => {
    const result = await service.retryDocument(request.params);
    response.status(202).json(result);
  };
  return {
    listDocuments,
    uploadDocument,
    completeDocumentUpload,
    retryDocument,
  };
};

export default createDocumentController;
