import { z } from "zod";

import { verificationInputSchema } from "@src/validations/legacy/statement-verification.schema";
import type { StatementVerificationRepository } from "@repositories/statement-verification.repository";
import { AppError } from "@utils/app-error";

const createStatementVerificationService = (
  repository: StatementVerificationRepository,
  enabled: boolean,
) => {
  const validate = (caseId: string, documentId: string) => {
    if (!enabled)
      throw new AppError(
        503,
        "EVIDENCE_DISABLED",
        "Synthetic evidence workflow is disabled",
      );
    if (!/^C-\d{4}$/.test(caseId) || !z.uuid().safeParse(documentId).success)
      throw new AppError(400, "INVALID_ID", "Invalid case or source reference");
  };

  const list = (caseId: string, documentId: string) => {
    validate(caseId, documentId);
    return repository.list(caseId, documentId);
  };

  const create = (
    caseId: string,
    documentId: string,
    requestKey: string | undefined,
    body: unknown,
  ) => {
    validate(caseId, documentId);
    const input = verificationInputSchema.safeParse(body);
    if (!input.success || !z.uuid().safeParse(requestKey).success)
      throw new AppError(
        400,
        "INVALID_VERIFICATION",
        "Confirm reviewed fields, valid statement dates, unique source rows and reconciled balances; use a UUID Idempotency-Key",
      );
    const { extractionId, confirmed, ...values } = input.data;
    if (!confirmed)
      throw new AppError(
        400,
        "CONFIRMATION_REQUIRED",
        "Confirm the original statement was reviewed",
      );
    return repository.create(
      caseId,
      documentId,
      extractionId,
      values,
      requestKey!,
    );
  };

  return { list, create };
};

export type StatementVerificationService = ReturnType<
  typeof createStatementVerificationService
>;

export default createStatementVerificationService;
