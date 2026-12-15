import type { Request, Response } from "express";

import { DOCUMENT_PROGRESS_EVENT_ERRORS } from "@constants/document-progress.constants";
import type { Identity } from "@models/underwriting.model";
import type {
  DocumentEventsService,
  DocumentProgressService,
} from "@src/types/document-progress.types";
import { AppError } from "@utils/app-error";

const createDocumentProgressController = ({
  progress,
  events,
}: {
  progress: DocumentProgressService;
  events?: DocumentEventsService;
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
    documentId: String(request.params.documentId),
  });
  const status = async (request: Request, response: Response) => {
    const snapshot = await progress.status(context({ request, response }));
    response.set("Cache-Control", "private, no-store").json(snapshot);
  };
  const stream = async (request: Request, response: Response) => {
    const input = context({ request, response });
    const snapshot = await progress.status(input);
    if (!events?.enabled) {
      const { code, message } =
        DOCUMENT_PROGRESS_EVENT_ERRORS.EVENTS_UNAVAILABLE;
      throw new AppError(503, code, message);
    }
    response.status(200);
    response.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    response.setHeader("Cache-Control", "private, no-cache, no-transform");
    response.setHeader("Connection", "keep-alive");
    response.setHeader("X-Accel-Buffering", "no");
    response.flushHeaders();
    const subscription = events.subscribe({
      organizationId: input.organizationId,
      documentId: input.documentId,
      response,
      initial: snapshot,
    });
    request.once("close", subscription.close);
  };
  return { status, stream };
};
export default createDocumentProgressController;
