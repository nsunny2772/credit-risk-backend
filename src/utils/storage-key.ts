import { z } from "zod";

import type { PolicyDocumentKeyInput } from "@src/types/storage.types";
import type { ExtractionArtifactInput } from "@src/types/extraction.types";

const id = (value: string) => z.string().uuid().parse(value);
export const buildPolicyDocumentKey = ({
  policyId,
  versionId,
}: PolicyDocumentKeyInput) =>
  `policies/${id(policyId)}/versions/${id(versionId)}/original.pdf`;
export const buildApplicationDocumentKey = ({
  tenantId,
  applicationId,
  documentId,
}: {
  tenantId: string;
  applicationId: string;
  documentId: string;
}) =>
  `tenants/${id(tenantId)}/applications/${id(applicationId)}/documents/${id(documentId)}/original`;
export const buildAssessmentReportKey = ({
  tenantId,
  assessmentId,
}: {
  tenantId: string;
  assessmentId: string;
}) => `tenants/${id(tenantId)}/reports/${id(assessmentId)}/report.pdf`;

export const buildExtractionArtifactKey = ({
  policyId,
  policyVersionId,
  pipelineVersion,
  sha256,
  artifact,
}: ExtractionArtifactInput) => {
  if (
    !/^[a-zA-Z0-9_-]{1,120}$/.test(pipelineVersion) ||
    !/^[a-f0-9]{64}$/.test(sha256)
  )
    throw new Error("Invalid extraction identity");
  return `policies/${id(policyId)}/versions/${id(policyVersionId)}/extractions/${pipelineVersion}/${artifact}-${sha256}.json`;
};
