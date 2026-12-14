import { EMBEDDING_ERRORS } from "@constants/policy-embedding.constants";
import type {
  PolicyEmbeddingApiDependencies,
  EmbeddingSelection,
  AcceptChunksInput,
} from "@src/types/policy-embedding.types";
import { throwError } from "@utils/throw-error";

const { NOT_CONFIGURED } = EMBEDDING_ERRORS;
const createPolicyEmbeddingApiService = ({
  repository,
  provider,
  producer,
}: PolicyEmbeddingApiDependencies) => {
  const accept = async (input: AcceptChunksInput) => {
    const result = await repository.accept(input);
    return result;
  };
  const request = async (input: EmbeddingSelection) => {
    if (!provider.configured || !producer.enqueuePolicyEmbeddings) {
      const { code, message } = NOT_CONFIGURED;
      throwError(503, code, message);
    }
    const payload = await repository.prepare({
      ...input,
      profile: provider.profile,
    });
    await producer.enqueuePolicyEmbeddings(payload);
    return { accepted: true, runId: payload.runId, profile: provider.profile };
  };
  const inspect = repository.inspect;
  return { accept, request, inspect };
};
export default createPolicyEmbeddingApiService;
