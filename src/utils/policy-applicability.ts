import { PolicyStatus } from "@constants/policy-governance.constants";
import type { PolicyVersionEntity } from "@src/entities/policyVersion.entity";
import type {
  PolicyApplicabilityInput,
  PolicyStatusInput,
} from "@src/types/policy-governance.types";

export const businessDate = (date = new Date()) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
export const policyProductCodes = (value: string) =>
  [
    ...new Set(
      value
        .split(/[,;\n]/)
        .map((code) => code.trim())
        .filter(Boolean),
    ),
  ].sort();
export const versionProducts = (policy: PolicyVersionEntity) =>
  policy.productCodes?.length ? policy.productCodes : [policy.productCode];

export const policyApplicable = ({
  policy,
  versions,
  date,
  productCode,
}: PolicyApplicabilityInput) => {
  if (
    ![PolicyStatus.APPROVED, PolicyStatus.RETIRED].includes(
      policy.status as PolicyStatus,
    ) ||
    !policy.approvedAt ||
    !policy.effectiveFrom ||
    policy.effectiveFrom > date ||
    (policy.effectiveTo && policy.effectiveTo < date) ||
    businessDate(policy.approvedAt) > date ||
    (policy.retiredAt && businessDate(policy.retiredAt) <= date) ||
    (policy.status === PolicyStatus.RETIRED && !policy.retiredAt)
  )
    return false;
  const effectiveFrom = policy.effectiveFrom;
  const scopes = productCode
    ? versionProducts(policy).filter((code) => code === productCode)
    : versionProducts(policy);
  return scopes.some(
    (scope) =>
      !versions.some(
        (version) =>
          version.id !== policy.id &&
          version.policyKey === policy.policyKey &&
          versionProducts(version).includes(scope) &&
          version.approvedAt &&
          businessDate(version.approvedAt) <= date &&
          version.effectiveFrom &&
          version.effectiveFrom > effectiveFrom &&
          version.effectiveFrom <= date &&
          (!version.retiredAt ||
            businessDate(version.retiredAt) >= version.effectiveFrom),
      ),
  );
};

export const policyDisplayStatus = ({
  policy,
  versions,
  date,
  metadataStatus,
  processingStatus,
}: PolicyStatusInput) => {
  if (policy.status === PolicyStatus.REJECTED) return "rejected";
  if (policy.status === PolicyStatus.RETIRED) return "retired";
  if (policy.status === PolicyStatus.APPROVED) {
    if (policy.effectiveFrom && policy.effectiveFrom > date)
      return "approved_scheduled";
    if (policyApplicable({ policy, versions, date })) return "active";
    const withoutSuccessors = policyApplicable({ policy, versions: [], date });
    if (withoutSuccessors) return "superseded";
    if (policy.effectiveTo && policy.effectiveTo < date) return "expired";
    return "approved_scheduled";
  }
  if (processingStatus === "FAILED" || metadataStatus === "FAILED")
    return "processing_failed";
  if (
    policy.status === PolicyStatus.CORRECTION_REQUESTED ||
    metadataStatus === "REVIEW_REQUIRED" ||
    processingStatus === "REVIEW_REQUIRED"
  )
    return "needs_review";
  if (
    [
      "PENDING",
      "PROCESSING",
      "UPLOAD_PENDING",
      "UPLOADED",
      "QUEUED",
      "TEXTRACT_PROCESSING",
      "NORMALIZING",
      "VALIDATING",
      "CHUNKING",
    ].includes(processingStatus ?? "") ||
    ["PENDING", "PROCESSING"].includes(metadataStatus ?? "")
  )
    return "processing";
  return "pending_approval";
};
