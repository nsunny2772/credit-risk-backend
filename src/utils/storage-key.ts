import { z } from "zod";

import type { ExtractionArtifactInput } from "@src/types/extraction.types";

const id = (value: string) => z.string().uuid().parse(value);
export const buildPolicyDocumentKey = ({
  tenantId,
  policyId,
  versionId,
}: {
  tenantId: string;
  policyId: string;
  versionId: string;
}) =>
  `tenants/${id(tenantId)}/policies/${id(policyId)}/versions/${id(versionId)}/original.pdf`;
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
  tenantId,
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
  return `tenants/${id(tenantId)}/policies/${id(policyId)}/versions/${id(policyVersionId)}/extractions/${pipelineVersion}/${artifact}-${sha256}.json`;
};
