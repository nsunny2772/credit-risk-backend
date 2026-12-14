import { CHUNK_ERRORS } from "@constants/chunking.constants";
import type { DocumentSelection } from "@models/document.model";
import type { ChunkRequestDependencies } from "@src/types/chunking.types";
import createPolicyChunker from "@services/documentService/policyChunking.service";
import { createTokenCounter } from "@utils/token-counter";
import { throwError } from "@utils/throw-error";

const { INELIGIBLE, UNAVAILABLE } = CHUNK_ERRORS;
const createPolicyChunkRequestService = ({
  config,
  repository,
  processing,
  producer,
}: ChunkRequestDependencies) => {
  const chunker = createPolicyChunker({
    tokens: createTokenCounter(),
    settings: {
      target: config.chunkTargetTokens,
      maximum: config.chunkMaxTokens,
      overlap: config.chunkOverlapTokens,
    },
  });
  const request = async ({
    identity,
    organizationId,
    id,
  }: DocumentSelection) => {
    const payload = await processing.getPayload({
      identity,
      organizationId,
      documentId: id,
    });
    const job = await repository.prepare({
      payload,
      chunkingVersion: chunker.version,
    });
    if (!job) {
      const { code, message } = INELIGIBLE;
      throwError(422, code, message);
    }
    if (!producer.enqueuePolicyChunks) {
      const { code, message } = UNAVAILABLE;
      throwError(503, code, message);
    }
    await producer.enqueuePolicyChunks(job);
    return {
      accepted: true,
      runId: job.runId,
      chunkingVersion: job.chunkingVersion,
    };
  };
  return { request };
};
export default createPolicyChunkRequestService;
