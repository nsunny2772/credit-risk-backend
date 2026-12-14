import { POLICY_RAG_ERRORS } from "@constants/policy-rag.constants";
import type {
  PolicyRagDependencies,
  PolicyRagService,
} from "@src/types/policy-rag.types";
import { throwError } from "@utils/throw-error";

const createPolicyRagService = ({
  retrieval,
  provider,
}: PolicyRagDependencies): PolicyRagService => {
  const answer: PolicyRagService["answer"] = async (input) => {
    const context = await retrieval.search(input);
    if (!context.passages.length)
      return {
        status: "insufficient_evidence",
        claims: [],
        sources: [],
        model: provider.model,
        profile: context.profile,
      };
    if (!provider.configured) {
      const { code, message } = POLICY_RAG_ERRORS.NOT_CONFIGURED;
      throwError(503, code, message);
    }
    const passages = context.passages.slice(0, 5);
    if (!passages.length)
      return {
        status: "insufficient_evidence",
        claims: [],
        sources: [],
        model: provider.model,
        profile: context.profile,
      };
    let remaining = 40000;
    const bounded = passages
      .map((passage) => {
        const text = passage.text.slice(0, Math.max(0, remaining));
        remaining -= text.length;
        return { ...passage, text };
      })
      .filter((passage) => passage.text.length);
    const result = await provider.answer({
      query: input.query,
      passages: bounded,
    });
    const sources = new Map(
      bounded.map((passage) => [passage.chunkId, passage]),
    );
    const citedIds = new Set<string>();
    for (const claim of result.claims) {
      for (const citation of claim.citations) {
        if (!sources.get(citation.chunkId)?.text.includes(citation.quote)) {
          const { code, message } = POLICY_RAG_ERRORS.INVALID;
          throwError(502, code, message);
        }
        citedIds.add(citation.chunkId);
      }
    }
    return {
      ...result,
      sources: context.passages.filter((passage) =>
        citedIds.has(passage.chunkId),
      ),
      model: provider.model,
      profile: context.profile,
    };
  };
  return { answer };
};
export default createPolicyRagService;
