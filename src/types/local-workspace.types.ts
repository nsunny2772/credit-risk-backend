import type {
  EmbeddingRepository,
  PolicyEmbeddingProvider,
} from "@src/types/policy-embedding.types";
import type { JobProducer } from "@src/types/job.types";
import type { Config } from "@config";
import type createApplicationRepository from "@repositories/application.repository";

export interface LocalWorkspaceDependencies {
  repository: Pick<
    ReturnType<typeof createApplicationRepository>,
    "organizations" | "createOrganization"
  >;
}

export interface LocalPolicyIndexingDependencies {
  config: Config;
  repository: EmbeddingRepository;
  provider: PolicyEmbeddingProvider;
  producer: JobProducer;
}
