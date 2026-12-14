import createFinancialMetricsRepository from "@repositories/financialMetrics.repository";
import type {
  FinancialMetricsDependencies,
  CalculateMetricsInput,
} from "@src/types/financial-metrics.types";
import type { ApplicationSelectionInput } from "@src/types/repository.types";

const createFinancialMetricsService = (
  dependencies: FinancialMetricsDependencies,
) => {
  const repository = createFinancialMetricsRepository(dependencies);
  const calculate = async (input: CalculateMetricsInput) => {
    const result = await repository.calculate(input);
    return result;
  };
  const list = async (input: ApplicationSelectionInput) => {
    const result = await repository.list(input);
    return result;
  };
  return { calculate, list };
};
export default createFinancialMetricsService;
