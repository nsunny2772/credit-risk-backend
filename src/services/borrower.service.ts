import type { BorrowerRepository } from "@repositories/borrower.repository";
import { AppError } from "@utils/app-error";

const createBorrowerService = (repository: BorrowerRepository) => {
  const list = () => repository.list();

  const workspace = async (id: string, byCase = false) => {
    if (!/^[BC]-[0-9]{4}$/.test(id))
      throw new AppError(400, "INVALID_ID", "Invalid borrower or case ID");
    const result = await repository.workspace(id, byCase);
    if (!result)
      throw new AppError(404, "NOT_FOUND", "Borrower case not found");
    return result;
  };

  const policies = () => repository.policies();

  return { list, workspace, policies };
};

export type BorrowerService = ReturnType<typeof createBorrowerService>;

export default createBorrowerService;
