import createPolicyRetrievalRepository from "@repositories/policyRetrieval.repository";
import type {
  PolicyRetrievalDependencies,
  PolicyRetrievalService,
} from "@src/types/policy-retrieval.types";

const createPolicyRetrievalService = (
  dependencies: PolicyRetrievalDependencies,
): PolicyRetrievalService => {
  const repository = createPolicyRetrievalRepository(dependencies);
  const search: PolicyRetrievalService["search"] = async (input) => {
    const result = await repository.search(input);
    return result;
  };
  return { search };
};

export default createPolicyRetrievalService;
