import { UnrecoverableError } from "bullmq";

import { JobErrorCategory } from "@constants/job.constants";
import {
  policyDocumentJobSchema,
  policyDocumentJobId,
} from "@src/jobs/policyDocument.job";
import createPolicyDocumentProcessingService from "@services/documentService/policyDocumentProcessing.service";
import type {
  PolicyProcessingDependencies,
  PolicyProcessorInput,
} from "@src/types/job.types";
import { ProcessingDeferredError } from "@utils/processing-deferred-error";
import { AppError } from "@utils/app-error";

const createPolicyDocumentProcessor = (
  dependencies: PolicyProcessingDependencies,
) => {
  const service = createPolicyDocumentProcessingService(dependencies);
  const process = async ({
    payload,
    jobId,
    attempt,
    maxAttempts,
    progress,
  }: PolicyProcessorInput) => {
    const parsed = policyDocumentJobSchema.safeParse(payload);
    if (!parsed.success || policyDocumentJobId(parsed.data) !== jobId)
      throw new UnrecoverableError(JobErrorCategory.INVALID_PAYLOAD);
    try {
      const result = await service.processDocument({
        payload: parsed.data,
        jobId,
        attempt,
        maxAttempts,
        progress,
      });
      return result;
    } catch (error) {
      if (error instanceof ProcessingDeferredError) throw error;
      if (error instanceof AppError && error.status < 500)
        throw new UnrecoverableError(
          error.code === JobErrorCategory.TEXTRACT_PERMANENT
            ? error.code
            : JobErrorCategory.INVALID_DOCUMENT,
        );
      throw new Error(
        error instanceof AppError
          ? Object.values(JobErrorCategory).includes(
              error.code as JobErrorCategory,
            )
            ? error.code
            : JobErrorCategory.STORAGE_UNAVAILABLE
          : JobErrorCategory.INFRASTRUCTURE_UNAVAILABLE,
        { cause: error },
      );
    }
  };
  return { process };
};
export default createPolicyDocumentProcessor;
