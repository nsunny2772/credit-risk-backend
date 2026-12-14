import createPolicyRulesRepository from "@repositories/policyRules.repository";
import type {
  PolicySourceTransition,
  PolicyRulesDependencies,
  RuleSetCreation,
  RuleSetTransition,
  RuleEvaluationInput,
  RuleSetSelection,
} from "@src/types/policy-rules.types";
import type { AssessmentSelectionInput } from "@src/types/underwriting-assessment.types";

const createPolicyRulesService = (dependencies: PolicyRulesDependencies) => {
  const repository = createPolicyRulesRepository(dependencies);
  const create = async (input: RuleSetCreation) => {
    const result = await repository.create(input);
    return result;
  };
  const list = async (input: Omit<RuleSetSelection, "ruleSetId">) => {
    const result = await repository.list(input);
    return result;
  };
  const transition = async (input: RuleSetTransition) => {
    const result = await repository.transition(input);
    return result;
  };
  const evaluate = async (input: RuleEvaluationInput) => {
    const result = await repository.evaluate(input);
    return result;
  };
  const evaluations = async (input: AssessmentSelectionInput) => {
    const result = await repository.evaluations(input);
    return result;
  };
  const transitionPolicy = async (input: PolicySourceTransition) => {
    const result = await repository.transitionPolicy(input);
    return result;
  };
  const policyDetails = repository.policyDetails;
  return {
    create,
    list,
    transition,
    evaluate,
    evaluations,
    transitionPolicy,
    policyDetails,
  };
};
export default createPolicyRulesService;
