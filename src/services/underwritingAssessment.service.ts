import createUnderwritingAssessmentRepository from "@repositories/underwritingAssessment.repository";
import type {
  UnderwritingAssessmentApiDependencies,
  AssessmentStartInput,
  AssessmentRetryInput,
  AssessmentSelectionInput,
} from "@src/types/underwriting-assessment.types";
import type { ApplicationSelectionInput } from "@src/types/repository.types";
import { throwError } from "@utils/throw-error";

const createUnderwritingAssessmentService = ({
  database,
  config,
  producer,
}: UnderwritingAssessmentApiDependencies) => {
  const repository = createUnderwritingAssessmentRepository({ database });
  const configured = () => {
    if (
      !config.underwritingAssessmentEnabled ||
      !config.underwritingAssessmentModel ||
      !config.s3Region ||
      !producer?.enqueueAssessment
    )
      throwError(
        503,
        "ASSESSMENT_NOT_CONFIGURED",
        "Configure assessment model access and the background queue",
      );
    return producer.enqueueAssessment;
  };
  const start = async (
    input: Omit<AssessmentStartInput, "model" | "retry">,
  ) => {
    const enqueue = configured();
    const payload = await repository.start({
      ...input,
      model: config.underwritingAssessmentModel,
    });
    await enqueue(payload);
    return { accepted: true, assessmentId: payload.assessmentId };
  };
  const retry = async (input: AssessmentRetryInput) => {
    const enqueue = configured();
    const previous = await repository.find(input);
    const payload = await repository.start({
      ...input,
      policyVersionId: previous.policyVersionId,
      assessmentDate: previous.assessmentDate,
      model: previous.model,
      retry: { assessmentId: previous.id, agent: input.agent },
    });
    await enqueue(payload);
    return { accepted: true, assessmentId: payload.assessmentId };
  };
  const find = async (input: AssessmentSelectionInput) => {
    const result = await repository.find(input);
    return result;
  };
  const list = async (input: ApplicationSelectionInput) => {
    const assessments = await repository.list(input);
    return { assessments };
  };
  return { start, retry, find, list };
};
export default createUnderwritingAssessmentService;
