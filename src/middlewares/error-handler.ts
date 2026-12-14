import type { ErrorRequestHandler } from "express";

import { AppError } from "@utils/app-error";

export const errorHandler: ErrorRequestHandler = (
  error: unknown,
  _request,
  response,
  next,
) => {
  if (response.headersSent) return next(error);
  if (error instanceof AppError) {
    response.status(error.status).json({
      requestId: response.locals.requestId,
      error: { code: error.code, message: error.message },
    });
    return;
  }
  const type =
    error && typeof error === "object" && "type" in error
      ? error.type
      : undefined;
  const status =
    type === "entity.parse.failed"
      ? 400
      : type === "entity.too.large"
        ? 413
        : type === "encoding.unsupported"
          ? 415
          : 500;
  response.status(status).json({
    requestId: response.locals.requestId,
    error: {
      code: status === 500 ? "INTERNAL_ERROR" : "INVALID_REQUEST",
      message:
        status === 500 ? "An unexpected error occurred" : "Invalid request",
    },
  });
};
