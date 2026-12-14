import { v4 as uuid } from "uuid";
import { UnrecoverableError } from "bullmq";

import {
  EMBEDDING_ERRORS,
  EmbeddingInputType,
  EmbeddingStatus,
} from "@constants/policy-embedding.constants";
import {
  policyEmbeddingJobId,
  policyEmbeddingJobSchema,
} from "@src/jobs/policyEmbedding.job";
import type {
  EmbeddingServiceDependencies,
  EmbeddingProcessInput,
} from "@src/types/policy-embedding.types";
import { ProcessingDeferredError } from "@utils/processing-deferred-error";
import { AppError } from "@utils/app-error";
import { throwError } from "@utils/throw-error";

const { INVALID, NOT_CONFIGURED, STALE, UNAVAILABLE } = EMBEDDING_ERRORS;
const createPolicyEmbeddingProcessing = ({
  config,
  repository,
  provider,
  logger,
}: EmbeddingServiceDependencies) => {
  const process = async ({
    payload: input,
    jobId,
    attempt,
    maxAttempts,
  }: EmbeddingProcessInput) => {
    const parsed = policyEmbeddingJobSchema.safeParse(input);
    if (!parsed.success || policyEmbeddingJobId(parsed.data) !== jobId)
      throw new UnrecoverableError(INVALID.code);
    const payload = parsed.data;
    const token = uuid();
    try {
      const run = await repository.begin({ payload, token });
      if (!run) return { status: EmbeddingStatus.EMBEDDED };
      if (!provider.configured) {
        const { code, message } = NOT_CONFIGURED;
        throwError(422, code, message);
      }
      if (
        run.profile !== provider.profile.id ||
        run.chunkCount > config.policyEmbeddingMaxChunks ||
        !run.chunkCount
      ) {
        const { code, message } = INVALID;
        throwError(422, code, message);
      }
      const chunks = await repository.pending({
        payload,
        token,
        limit: config.policyEmbeddingBatchSize,
      });
      if (chunks.length) {
        const vectors = await provider.embed({
          texts: chunks.map((chunk) => chunk.searchText),
          inputType: EmbeddingInputType.DOCUMENT,
        });
        await repository.persist({ payload, token, chunks, vectors });
        logger.info("policy_embedding_batch", {
          tenantId: payload.tenantId,
          runId: payload.runId,
          profile: run.profile,
          count: chunks.length,
          dimensions: run.dimensions,
        });
      }
      if (await repository.finish({ payload, token }))
        return { status: EmbeddingStatus.EMBEDDED };
      throw new ProcessingDeferredError(config.policyEmbeddingBatchDelayMs);
    } catch (error) {
      if (error instanceof ProcessingDeferredError) throw error;
      if (error instanceof AppError && error.code === STALE.code)
        throw new UnrecoverableError(STALE.code);
      const permanent = error instanceof AppError && error.status < 500;
      await repository.fail({
        payload,
        token,
        terminal: permanent || attempt >= maxAttempts,
        code: error instanceof AppError ? error.code : UNAVAILABLE.code,
      });
      if (permanent) throw new UnrecoverableError(error.code);
      throw new Error(UNAVAILABLE.code, { cause: error });
    }
  };
  return { process };
};
export default createPolicyEmbeddingProcessing;
