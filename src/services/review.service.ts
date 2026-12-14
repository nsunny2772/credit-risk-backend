import createReviewRepository from "@repositories/review.repository";
import type {
  ReviewDependencies,
  ReviewActionInput,
  ReviewHistoryInput,
} from "@src/types/review.types";
import type { AssessmentSelectionInput } from "@src/types/underwriting-assessment.types";

const createReviewService = (dependencies: ReviewDependencies) => {
  const repository = createReviewRepository(dependencies);
  const read = async (input: AssessmentSelectionInput) => {
    const result = await repository.read(input);
    return result;
  };
  const history = async (input: ReviewHistoryInput) => {
    const result = await repository.history(input);
    return result;
  };
  const act = async (input: ReviewActionInput) => {
    const result = await repository.act(input);
    return result;
  };
  return { read, history, act };
};
export default createReviewService;
