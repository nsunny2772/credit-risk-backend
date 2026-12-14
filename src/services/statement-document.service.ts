import { createHash } from "node:crypto";

import { PNG } from "pngjs";
import { z } from "zod";

import type { StatementDocumentRepository } from "@repositories/statement-document.repository";
import { AppError } from "@utils/app-error";

export const validateStatementImage = (body: unknown) => {
  if (
    !Buffer.isBuffer(body) ||
    !body.length ||
    body.length > 3145728 ||
    body.length < 33 ||
    body.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a"
  )
    throw new AppError(
      415,
      "INVALID_IMAGE",
      "Upload one PNG statement image up to 3 MB",
    );
  const width = body.readUInt32BE(16);
  const height = body.readUInt32BE(20);
  if (!width || !height || width > 2500 || height > 3500)
    throw new AppError(
      422,
      "IMAGE_DIMENSIONS",
      "Statement image must be at most 2500 by 3500 pixels",
    );
  try {
    PNG.sync.read(body, { checkCRC: true });
  } catch {
    throw new AppError(
      422,
      "INVALID_IMAGE",
      "Statement image is damaged or unsupported",
    );
  }
  return {
    content: body,
    sha256: createHash("sha256").update(body).digest("hex"),
    width,
    height,
  };
};

const createStatementDocumentService = (
  repository: StatementDocumentRepository,
  enabled: boolean,
) => {
  const validate = (caseId: string, id: string) => {
    if (!enabled)
      throw new AppError(
        503,
        "EVIDENCE_DISABLED",
        "Synthetic evidence workflow is disabled",
      );
    if (!/^C-\d{4}$/.test(caseId) || !z.uuid().safeParse(id).success)
      throw new AppError(
        400,
        "INVALID_ID",
        "Invalid case or document reference",
      );
  };

  const list = (caseId: string, requestId: string) => {
    validate(caseId, requestId);
    return repository.list(caseId, requestId);
  };

  const content = (caseId: string, documentId: string) => {
    validate(caseId, documentId);
    return repository.content(caseId, documentId);
  };

  const create = (
    caseId: string,
    requestId: string,
    requestKey: string | undefined,
    body: unknown,
  ) => {
    validate(caseId, requestId);
    if (!z.uuid().safeParse(requestKey).success)
      throw new AppError(
        400,
        "INVALID_REQUEST_KEY",
        "A UUID Idempotency-Key header is required",
      );
    return repository.create(
      caseId,
      requestId,
      requestKey!,
      validateStatementImage(body),
    );
  };

  return { list, content, create };
};

export type StatementDocumentService = ReturnType<
  typeof createStatementDocumentService
>;

export default createStatementDocumentService;
