import { LOCAL_OPERATOR } from "@constants/operator.constants";
import { EMBEDDING_ERRORS } from "@constants/policy-embedding.constants";
import type { LocalPolicyIndexingDependencies } from "@src/types/policy-embedding.types";
import type { ChunkJob } from "@src/types/chunking.types";
import { throwError } from "@utils/throw-error";

const createLocalPolicyIndexingService = ({
  repository,
  provider,
  producer,
}: LocalPolicyIndexingDependencies) => {
  const index = async (payload: ChunkJob) => {
    if (!provider.configured) return;
    if (!producer.enqueuePolicyEmbeddings) {
      const { code, message } = EMBEDDING_ERRORS.NOT_CONFIGURED;
      throwError(503, code, message);
    }
    const selection = {
      identity: { subject: LOCAL_OPERATOR },
      id: payload.documentId,
      chunkRunId: payload.runId,
    };
    await repository.accept({
      ...selection,
      reason:
        "Automatic structural validation for policy indexing; this does not approve the policy",
    });
    const job = await repository.prepare({
      ...selection,
      profile: provider.profile,
    });
    await producer.enqueuePolicyEmbeddings(job);
  };
  return { index };
};
export default createLocalPolicyIndexingService;
