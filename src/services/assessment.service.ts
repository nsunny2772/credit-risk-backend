import type { AssessmentRepository } from "@repositories/assessment.repository";
import { AppError } from "@utils/app-error";

const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const validateCase = (id: string) => {
  if (!/^C-\d{4}$/.test(id))
    throw new AppError(400, "INVALID_ID", "Invalid case ID");
};

const createAssessmentService = (repository: AssessmentRepository) => {
  const list = async (caseId: string) => {
    validateCase(caseId);
    if (!(await repository.caseExists(caseId)))
      throw new AppError(404, "NOT_FOUND", "Borrower case not found");
    return repository.list(caseId);
  };

  const find = async (caseId: string, id: string) => {
    validateCase(caseId);
    if (!uuid.test(id))
      throw new AppError(400, "INVALID_ID", "Invalid assessment ID");
    const result = await repository.find(caseId, id);
    if (!result)
      throw new AppError(404, "NOT_FOUND", "Assessment not found in this case");
    return result;
  };

  const create = (caseId: string, requestKey: string | undefined) => {
    validateCase(caseId);
    if (!requestKey || !uuid.test(requestKey))
      throw new AppError(
        400,
        "INVALID_REQUEST_KEY",
        "A UUID Idempotency-Key header is required",
      );
    return repository.create(caseId, requestKey);
  };

  return { list, find, create };
};

export type AssessmentService = ReturnType<typeof createAssessmentService>;

export default createAssessmentService;
