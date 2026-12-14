import { z } from "zod";

import type { EvidenceRequestRepository } from "@repositories/evidence-request.repository";
import { AppError } from "@utils/app-error";

const input = z.object({ statementId: z.string().min(1).max(80) }).strict();
const key = z.uuid();

const createEvidenceRequestService = (
  repository: EvidenceRequestRepository,
  enabled: boolean,
) => {
  const validate = (caseId: string) => {
    if (!enabled)
      throw new AppError(
        503,
        "EVIDENCE_DISABLED",
        "Synthetic evidence workflow is disabled",
      );
    if (!/^C-\d{4}$/.test(caseId))
      throw new AppError(400, "INVALID_ID", "Invalid case ID");
  };

  const list = (caseId: string) => {
    validate(caseId);
    return repository.list(caseId);
  };

  const create = (
    caseId: string,
    body: unknown,
    requestKey: string | undefined,
  ) => {
    validate(caseId);
    const parsed = input.safeParse(body);
    if (!parsed.success)
      throw new AppError(400, "INVALID_REQUEST", "Send only a statementId");
    if (!key.safeParse(requestKey).success)
      throw new AppError(
        400,
        "INVALID_REQUEST_KEY",
        "A UUID Idempotency-Key header is required",
      );
    return repository.create(caseId, parsed.data.statementId, requestKey!);
  };

  return { list, create };
};

export type EvidenceRequestService = ReturnType<
  typeof createEvidenceRequestService
>;

export default createEvidenceRequestService;
