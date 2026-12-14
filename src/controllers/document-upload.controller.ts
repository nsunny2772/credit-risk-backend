import type { Request, Response, RequestHandler } from "express";
import { z } from "zod";

import { documentSchema, DocumentType } from "@models/document.model";
import type { Identity } from "@models/underwriting.model";
import type { DocumentService } from "@src/types/document.types";
import type { UploadService } from "@src/types/upload.types";
import { AppError } from "@utils/app-error";

const createDocumentUploadController = ({
  uploadService,
  documentService,
}: {
  uploadService: UploadService;
  documentService: DocumentService;
}) => {
  const context = ({
    request,
    response,
  }: {
    request: Request;
    response: Response;
  }) => ({
    identity: response.locals.identity as Identity,
    organizationId: String(request.params.organizationId),
    id: String(request.params.documentId),
  });
  const capabilities = async (request: Request, response: Response) => {
    const { identity, organizationId } = context({ request, response });
    response.json(
      await documentService.getUploadCapabilities({ identity, organizationId }),
    );
  };
  const reserve = async (request: Request, response: Response) => {
    const input = documentSchema.safeParse(request.body);
    const key = z.string().uuid().safeParse(request.header("Idempotency-Key"));
    if (!input.success || !key.success)
      throw new AppError(
        400,
        "INVALID_DOCUMENT",
        "Provide valid document metadata and a UUID Idempotency-Key",
      );
    const { identity, organizationId } = context({ request, response });
    response.set("Cache-Control", "private, no-store");
    response.status(201).json(
      await uploadService.initializeUpload({
        identity,
        organizationId,
        input: input.data,
        key: key.data,
      }),
    );
  };
  const list = async (request: Request, response: Response) => {
    const input = z
      .discriminatedUnion("type", [
        z
          .object({
            type: z.literal(DocumentType.POLICY),
            after: z.string().uuid().optional(),
          })
          .strict(),
        z
          .object({
            type: z.literal(DocumentType.BORROWER),
            applicationId: z.string().uuid(),
            after: z.string().uuid().optional(),
          })
          .strict(),
      ])
      .safeParse(request.query);
    if (!input.success)
      throw new AppError(
        400,
        "INVALID_DOCUMENT_QUERY",
        "Select policy documents or an application and a valid cursor",
      );
    const { identity, organizationId } = context({ request, response });
    const query = input.data;
    response.json(
      await documentService.listDocuments({
        identity,
        organizationId,
        type: query.type,
        applicationId:
          query.type === DocumentType.BORROWER
            ? query.applicationId
            : undefined,
        after: query.after,
      }),
    );
  };
  const complete = async (request: Request, response: Response) => {
    const { identity, organizationId, id } = context({ request, response });
    response.set("Cache-Control", "private, no-store");
    response.json(
      await uploadService.completeUpload({ identity, organizationId, id }),
    );
  };
  const download = async (request: Request, response: Response) => {
    const { identity, organizationId, id } = context({ request, response });
    const query = z
      .object({ view: z.literal("inline").optional() })
      .strict()
      .parse(request.query);
    const result = await documentService.getDownloadUrl({
      identity,
      organizationId,
      id,
      inline: query.view === "inline",
    });
    response.set("Cache-Control", "private, no-store").json(result);
  };
  const remove = async (request: Request, response: Response) => {
    const result = await documentService.remove(context({ request, response }));
    response.json(result);
  };
  const activeWrite: RequestHandler = async (request, response, next) => {
    if (["POST", "PUT", "PATCH"].includes(request.method))
      await documentService.assertActive(context({ request, response }));
    next();
  };
  return {
    capabilities,
    reserve,
    list,
    complete,
    download,
    remove,
    activeWrite,
  };
};
export default createDocumentUploadController;
