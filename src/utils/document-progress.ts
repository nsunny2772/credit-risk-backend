import {
  DOCUMENT_PROGRESS_FAILURE_MESSAGES,
  DOCUMENT_PROGRESS_STAGE_LABELS,
  DOCUMENT_PROGRESS_STAGES,
  DocumentOverallStatus,
  DocumentProgressEventName,
  DocumentProgressStage,
  DocumentStageStatus,
} from "@constants/document-progress.constants";
import type {
  DocumentProgressSnapshot,
  DocumentProgressStageSnapshot,
} from "@src/types/document-progress.types";
import type { DocumentProgressStageEntity } from "@src/entities/documentProgressStage.entity";
import type { DocumentEntity } from "@src/entities/document.entity";
import type { PolicyMetadataEntity } from "@src/entities/policyMetadata.entity";
import type { ProcessingEntity } from "@src/entities/processing.entity";
import { ProcessingStatus } from "@constants/job.constants";
import { MetadataStatus } from "@constants/policy-metadata.constants";
import { DocumentType } from "@models/document.model";

const rank: Record<ProcessingStatus, number> = {
  [ProcessingStatus.UPLOADED]: 0,
  [ProcessingStatus.QUEUED]: 1,
  [ProcessingStatus.PROCESSING]: 1,
  [ProcessingStatus.TEXTRACT_PROCESSING]: 2,
  [ProcessingStatus.NORMALIZING]: 3,
  [ProcessingStatus.VALIDATING]: 4,
  [ProcessingStatus.PARSED]: 5,
  [ProcessingStatus.REVIEW_REQUIRED]: 5,
  [ProcessingStatus.CHUNKING]: 6,
  [ProcessingStatus.CHUNKED]: 7,
  [ProcessingStatus.PROCESSED]: 7,
  [ProcessingStatus.FAILED]: -1,
};

const iso = (value: Date | string | null | undefined) => {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};
const later = (values: (Date | string | null | undefined)[]) =>
  values.reduce<Date | null>((latest, value) => {
    if (!value) return latest;
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return latest;
    return !latest || date > latest ? date : latest;
  }, null);
const earlier = (values: (Date | string | null | undefined)[]) =>
  values.reduce<Date | null>((earliest, value) => {
    if (!value) return earliest;
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return earliest;
    return !earliest || date < earliest ? date : earliest;
  }, null);

const derivedStatus = ({
  stage,
  uploadFirst,
  processingStatus,
  metadataStatus,
  storedAt,
}: {
  stage: DocumentProgressStage;
  uploadFirst: boolean;
  processingStatus: ProcessingStatus | null;
  metadataStatus: MetadataStatus | null;
  storedAt: Date | null;
}): DocumentStageStatus => {
  const processingRank = processingStatus ? rank[processingStatus] : -1;
  switch (stage) {
    case DocumentProgressStage.UPLOADED:
      return storedAt || processingStatus
        ? DocumentStageStatus.COMPLETED
        : DocumentStageStatus.PROCESSING;
    case DocumentProgressStage.QUEUED:
      return processingRank >= 2
        ? DocumentStageStatus.COMPLETED
        : processingStatus === ProcessingStatus.QUEUED
          ? DocumentStageStatus.PROCESSING
          : DocumentStageStatus.PENDING;
    case DocumentProgressStage.TEXTRACT_SUBMITTED:
      return processingRank >= 2
        ? DocumentStageStatus.COMPLETED
        : processingStatus === ProcessingStatus.PROCESSING
          ? DocumentStageStatus.PROCESSING
          : DocumentStageStatus.PENDING;
    case DocumentProgressStage.TEXTRACT_PROCESSING:
      return processingRank >= 3
        ? DocumentStageStatus.COMPLETED
        : processingStatus === ProcessingStatus.TEXTRACT_PROCESSING
          ? DocumentStageStatus.PROCESSING
          : DocumentStageStatus.PENDING;
    case DocumentProgressStage.TEXTRACT_COMPLETED:
      return processingRank >= 3
        ? DocumentStageStatus.COMPLETED
        : DocumentStageStatus.PENDING;
    case DocumentProgressStage.NORMALIZATION_PROCESSING:
      return processingRank >= 4
        ? DocumentStageStatus.COMPLETED
        : processingStatus === ProcessingStatus.NORMALIZING
          ? DocumentStageStatus.PROCESSING
          : DocumentStageStatus.PENDING;
    case DocumentProgressStage.NORMALIZATION_COMPLETED:
      return processingRank >= 4
        ? DocumentStageStatus.COMPLETED
        : DocumentStageStatus.PENDING;
    case DocumentProgressStage.QUALITY_VALIDATION:
      if (metadataStatus === MetadataStatus.REVIEW_REQUIRED)
        return DocumentStageStatus.COMPLETED;
      if (processingStatus === ProcessingStatus.REVIEW_REQUIRED)
        return DocumentStageStatus.REVIEW_REQUIRED;
      return processingRank >= 5
        ? DocumentStageStatus.COMPLETED
        : processingStatus === ProcessingStatus.VALIDATING
          ? DocumentStageStatus.PROCESSING
          : DocumentStageStatus.PENDING;
    case DocumentProgressStage.METADATA_EXTRACTION:
      if (!uploadFirst) return DocumentStageStatus.SKIPPED;
      if (metadataStatus === MetadataStatus.READY)
        return DocumentStageStatus.COMPLETED;
      if (metadataStatus === MetadataStatus.REVIEW_REQUIRED)
        return DocumentStageStatus.REVIEW_REQUIRED;
      if (metadataStatus === MetadataStatus.FAILED)
        return DocumentStageStatus.FAILED;
      if (metadataStatus === MetadataStatus.PROCESSING)
        return DocumentStageStatus.PROCESSING;
      return processingRank >= 6
        ? DocumentStageStatus.COMPLETED
        : DocumentStageStatus.PENDING;
    case DocumentProgressStage.CHUNKING:
      return processingRank >= 7
        ? DocumentStageStatus.COMPLETED
        : processingStatus === ProcessingStatus.CHUNKING
          ? DocumentStageStatus.PROCESSING
          : DocumentStageStatus.PENDING;
    case DocumentProgressStage.COMPLETED:
      return processingRank >= 7
        ? DocumentStageStatus.COMPLETED
        : DocumentStageStatus.PENDING;
  }
};

const stageMessage = (
  stage: DocumentProgressStage,
  status: DocumentStageStatus,
) => {
  const label = DOCUMENT_PROGRESS_STAGE_LABELS[stage];
  if (status === DocumentStageStatus.FAILED) return `${label} failed`;
  if (status === DocumentStageStatus.REVIEW_REQUIRED)
    return `${label} needs analyst review`;
  if (status === DocumentStageStatus.SKIPPED)
    return `${label} is not applicable`;
  return label;
};

const failureMessage = (code: string) =>
  DOCUMENT_PROGRESS_FAILURE_MESSAGES[code] ??
  "Document processing did not complete";

export const documentProgressEventName = (
  status: DocumentOverallStatus,
): DocumentProgressEventName => {
  if (status === DocumentOverallStatus.COMPLETED)
    return DocumentProgressEventName.COMPLETED;
  if (status === DocumentOverallStatus.FAILED)
    return DocumentProgressEventName.FAILED;
  if (status === DocumentOverallStatus.REVIEW_REQUIRED)
    return DocumentProgressEventName.REVIEW_REQUIRED;
  return DocumentProgressEventName.PROGRESS;
};

export const buildDocumentProgressSnapshot = ({
  document,
  processing,
  metadata,
  stages,
  changed,
}: {
  document: Pick<
    DocumentEntity,
    "id" | "uploadFirst" | "createdAt" | "storedAt" | "status" | "type"
  >;
  processing: ProcessingEntity | null;
  metadata: PolicyMetadataEntity | null;
  stages: DocumentProgressStageEntity[];
  changed?: {
    stage: DocumentProgressStage;
    status: DocumentStageStatus;
  } | null;
}): DocumentProgressSnapshot => {
  const rows = new Map(stages.map((row) => [row.stage, row]));
  const processingStatus = processing?.status ?? null;
  const metadataStatus = metadata?.status ?? null;
  const uploadFirst = document.uploadFirst === true;
  const stageSnapshots: DocumentProgressStageSnapshot[] =
    DOCUMENT_PROGRESS_STAGES.map((stage) => {
      const row = rows.get(stage);
      const status =
        row?.status ??
        derivedStatus({
          stage,
          uploadFirst,
          processingStatus,
          metadataStatus,
          storedAt: document.storedAt,
        });
      return {
        stage,
        status,
        errorCode: row?.errorCode ?? null,
        startedAt: iso(row?.startedAt),
        completedAt: iso(row?.completedAt),
        updatedAt:
          iso(row?.updatedAt) ??
          iso(processing?.updatedAt) ??
          iso(document.createdAt) ??
          new Date().toISOString(),
      };
    });

  const failed = [...stageSnapshots]
    .reverse()
    .find((stage) => stage.status === DocumentStageStatus.FAILED);
  const review = [...stageSnapshots]
    .reverse()
    .find((stage) => stage.status === DocumentStageStatus.REVIEW_REQUIRED);
  const completed = stageSnapshots.find(
    (stage) => stage.stage === DocumentProgressStage.COMPLETED,
  );
  let overallStatus: DocumentOverallStatus;
  if (
    processingStatus === ProcessingStatus.FAILED ||
    metadataStatus === MetadataStatus.FAILED ||
    failed
  )
    overallStatus = DocumentOverallStatus.FAILED;
  else if (
    processingStatus === ProcessingStatus.REVIEW_REQUIRED ||
    metadataStatus === MetadataStatus.REVIEW_REQUIRED ||
    review
  )
    overallStatus = DocumentOverallStatus.REVIEW_REQUIRED;
  else if (
    completed?.status === DocumentStageStatus.COMPLETED ||
    (processingStatus && rank[processingStatus] >= 7)
  )
    overallStatus = DocumentOverallStatus.COMPLETED;
  else if (!processing || processingStatus === ProcessingStatus.UPLOADED)
    overallStatus = DocumentOverallStatus.UPLOADED;
  else if (processingStatus === ProcessingStatus.QUEUED)
    overallStatus = DocumentOverallStatus.QUEUED;
  else overallStatus = DocumentOverallStatus.PROCESSING;

  let currentStage =
    stageSnapshots.find(
      (stage) => stage.status === DocumentStageStatus.PROCESSING,
    ) ??
    stageSnapshots.find(
      (stage) => stage.status === DocumentStageStatus.FAILED,
    ) ??
    stageSnapshots.find(
      (stage) => stage.status === DocumentStageStatus.PENDING,
    ) ??
    stageSnapshots[stageSnapshots.length - 1]!;

  if (overallStatus === DocumentOverallStatus.COMPLETED)
    currentStage =
      stageSnapshots.find(
        (stage) => stage.stage === DocumentProgressStage.COMPLETED,
      ) ?? currentStage;
  if (overallStatus === DocumentOverallStatus.REVIEW_REQUIRED && review)
    currentStage = review;
  if (overallStatus === DocumentOverallStatus.FAILED) {
    const failedStage =
      failed ??
      stageSnapshots.find(
        (stage) => stage.status !== DocumentStageStatus.COMPLETED,
      ) ??
      currentStage;
    currentStage = failedStage;
    if (failedStage.status !== DocumentStageStatus.FAILED)
      failedStage.status = DocumentStageStatus.FAILED;
  }
  if (
    overallStatus === DocumentOverallStatus.REVIEW_REQUIRED &&
    currentStage.status !== DocumentStageStatus.REVIEW_REQUIRED &&
    currentStage.status !== DocumentStageStatus.COMPLETED
  )
    currentStage.status = DocumentStageStatus.REVIEW_REQUIRED;

  const fallbackUpdated =
    iso(processing?.updatedAt) ??
    iso(metadata?.updatedAt) ??
    iso(document.createdAt) ??
    new Date().toISOString();
  const updatedAt =
    iso(
      later([
        ...stageSnapshots.map((stage) => stage.updatedAt),
        processing?.updatedAt,
        metadata?.updatedAt,
        document.storedAt,
        document.createdAt,
      ]),
    ) ?? fallbackUpdated;
  const startedAt =
    iso(
      earlier([
        ...stageSnapshots.map((stage) => stage.startedAt),
        document.storedAt,
        processing?.createdAt,
        document.createdAt,
      ]),
    ) ?? fallbackUpdated;
  const terminal =
    overallStatus === DocumentOverallStatus.COMPLETED ||
    overallStatus === DocumentOverallStatus.FAILED ||
    overallStatus === DocumentOverallStatus.REVIEW_REQUIRED;
  const completedAt = terminal
    ? iso(
        later([
          ...stageSnapshots.map((stage) => stage.completedAt),
          processing?.updatedAt,
          metadata?.updatedAt,
        ]),
      )
    : null;
  const code =
    currentStage.errorCode ??
    processing?.errorCategory ??
    (metadataStatus === MetadataStatus.FAILED
      ? "METADATA_FAILED"
      : "PROCESSING_FAILED");
  const stage = changed?.stage ?? currentStage.stage;
  const status =
    changed?.status ??
    stageSnapshots.find((item) => item.stage === currentStage.stage)!.status;
  if (document.type !== DocumentType.POLICY)
    throw new Error("Processing progress is available for policy documents");

  return {
    documentId: document.id,
    overallStatus,
    currentStage: currentStage.stage,
    stage,
    status,
    stages: stageSnapshots,
    startedAt,
    completedAt,
    updatedAt,
    message: stageMessage(stage, status),
    failure:
      overallStatus === DocumentOverallStatus.FAILED
        ? {
            stage: currentStage.stage,
            code,
            message: failureMessage(code),
            at: updatedAt,
          }
        : null,
    metadataStatus,
    reviewRequired: overallStatus === DocumentOverallStatus.REVIEW_REQUIRED,
  };
};
