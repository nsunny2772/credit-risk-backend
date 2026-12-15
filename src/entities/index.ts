import { DocumentProgressStageEntity } from "@src/entities/documentProgressStage.entity";
import { DocumentRemovalEntity } from "@src/entities/documentRemoval.entity";
import { PolicyMetadataEntity } from "@src/entities/policyMetadata.entity";
import { AssessmentReportEntity } from "@src/entities/assessmentReport.entity";
import { ReviewEventEntity } from "@src/entities/reviewEvent.entity";
import { PolicyRuleSetEntity } from "@src/entities/policyRuleSet.entity";
import { PolicyRuleEvaluationEntity } from "@src/entities/policyRuleEvaluation.entity";
import { UnderwritingAssessmentEntity } from "@src/entities/underwritingAssessment.entity";
import { FinancialMetricRunEntity } from "@src/entities/financialMetricRun.entity";
import { BorrowerExtractionEntity } from "@src/entities/borrowerExtraction.entity";
import { PolicyChunkAcceptanceEntity } from "@src/entities/policyChunkAcceptance.entity";
import { PolicyEmbeddingRunEntity } from "@src/entities/policyEmbeddingRun.entity";
import { PolicyVectorEntity } from "@src/entities/policyVector.entity";
import { PolicyChunkRunEntity } from "@src/entities/policyChunkRun.entity";
import { PolicyDocumentChunkEntity } from "@src/entities/policyDocumentChunk.entity";
import { PolicyExtractionEntity } from "@src/entities/policyExtraction.entity";
import { OrganizationEntity } from "@src/entities/organization.entity";
import { MembershipEntity } from "@src/entities/membership.entity";
import { ApplicationEntity } from "@src/entities/application.entity";
import { DocumentEntity } from "@src/entities/document.entity";
import { PolicyVersionEntity } from "@src/entities/policyVersion.entity";
import { ProcessingEntity } from "@src/entities/processing.entity";
import { AuditEntity } from "@src/entities/audit.entity";
import { PolicyChunkEntity } from "@src/entities/policyChunk.entity";

export const underwritingEntities = [
  DocumentProgressStageEntity,
  DocumentRemovalEntity,
  PolicyMetadataEntity,
  AssessmentReportEntity,
  ReviewEventEntity,
  PolicyRuleSetEntity,
  PolicyRuleEvaluationEntity,
  UnderwritingAssessmentEntity,
  FinancialMetricRunEntity,
  BorrowerExtractionEntity,
  PolicyChunkAcceptanceEntity,
  PolicyEmbeddingRunEntity,
  PolicyVectorEntity,

  PolicyChunkRunEntity,
  PolicyDocumentChunkEntity,
  PolicyExtractionEntity,
  OrganizationEntity,
  MembershipEntity,
  ApplicationEntity,
  DocumentEntity,
  PolicyVersionEntity,
  ProcessingEntity,
  AuditEntity,
  PolicyChunkEntity,
];
