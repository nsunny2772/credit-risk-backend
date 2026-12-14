import { z } from "zod";

import type { ProcessingStatus } from "@constants/job.constants";
import type { Identity } from "@models/underwriting.model";

export enum DocumentType {
  POLICY = "policy",
  BORROWER = "borrower",
}

export enum DocumentStatus {
  UPLOAD_PENDING = "awaiting_upload",
  STORED = "stored",
}

export enum DocumentUploadStatus {
  UPLOAD_PENDING = "UPLOAD_PENDING",
  UPLOADED = "UPLOADED",
}

export enum DocumentMimeType {
  PDF = "application/pdf",
  PNG = "image/png",
  JPEG = "image/jpeg",
  CSV = "text/csv",
}

export const maxDocumentBytes = 20 * 1024 * 1024;
const common = {
  title: z.string().trim().min(1).max(200),
  fileName: z
    .string()
    .min(1)
    .max(200)
    .regex(/^[^/\\]+$/)
    .refine((name) =>
      Array.from(name).every(
        (char) => char.charCodeAt(0) >= 32 && char.charCodeAt(0) !== 127,
      ),
    ),
  byteSize: z.number().int().min(1).max(maxDocumentBytes),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
};
export const documentSchema = z.discriminatedUnion("type", [
  z
    .object({
      ...common,
      title: common.title.optional(),
      type: z.literal(DocumentType.POLICY),
      documentType: z.literal(DocumentType.POLICY),
      mediaType: z.literal(DocumentMimeType.PDF),
      policyKey: z.string().trim().min(1).max(100).optional(),
      policyVersion: z.string().trim().min(1).max(100).optional(),
      productCode: z.string().trim().min(1).max(100).optional(),
    })
    .strict()
    .refine(
      (input) => input.fileName.toLowerCase().endsWith(".pdf"),
      "Policy files must use the PDF extension",
    )
    .refine((input) => {
      const count = [
        input.title,
        input.policyKey,
        input.policyVersion,
        input.productCode,
      ].filter(Boolean).length;
      return count === 0 || count === 4;
    }, "Provide either only file metadata or all legacy business metadata")
    .transform((input) => ({
      ...input,
      uploadFirst: !input.policyKey,
      title: input.title ?? input.fileName,
      policyKey: input.policyKey ?? `upload-${input.sha256}`,
      policyVersion: input.policyVersion ?? "pending",
      productCode: input.productCode ?? "unconfigured",
    })),
  z
    .object({
      ...common,
      type: z.literal(DocumentType.BORROWER),
      applicationId: z.string().uuid(),
      documentType: z.enum([
        "bank_statement",
        "loan_history",
        "loan_schedule",
        "credit_bureau",
        "income_statement",
        "balance_sheet",
        "profit_loss",
        "tax_return",
        "gst_return",
        "other",
      ]),
      mediaType: z.enum([
        DocumentMimeType.PDF,
        DocumentMimeType.PNG,
        DocumentMimeType.JPEG,
        DocumentMimeType.CSV,
      ]),
    })
    .strict(),
]);
export type NewDocument = z.infer<typeof documentSchema>;
export interface DocumentRecord {
  uploadFirst?: boolean;
  metadataStatus?: string | null;
  policyStatus?: string | null;
  effectiveFrom?: string | null;
  effectiveTo?: string | null;
  approvedAt?: string | null;
  lifecycleStatus?: string;
  indexingStatus?: string;
  productCodes?: string[];
  organizationId: string;
  id: string;
  type: DocumentType;
  applicationId: string | null;
  documentType: string;
  title: string;
  policyKey: string | null;
  policyVersion: string | null;
  productCode: string | null;
  fileName: string;
  mediaType: string;
  byteSize: number;
  sha256: string;
  objectKey: string;
  storageNamespace: string;
  status: DocumentStatus;
  createdAt: string;
  storedAt: string | null;
  createdBy: string;
  processingStatus?: ProcessingStatus | "not_started";
}
export const publicDocument = (row: DocumentRecord) => ({
  id: row.id,
  type: row.type,
  applicationId: row.applicationId,
  documentType: row.documentType,
  title: row.title,
  uploadFirst: row.uploadFirst ?? false,
  metadataStatus: row.metadataStatus ?? null,
  policyStatus: row.policyStatus ?? null,
  effectiveFrom: row.effectiveFrom ?? null,
  effectiveTo: row.effectiveTo ?? null,
  approvedAt: row.approvedAt ?? null,
  lifecycleStatus: row.lifecycleStatus ?? null,
  indexingStatus: row.indexingStatus ?? "not_started",
  policyKey: row.policyKey,
  policyVersion: row.policyVersion,
  productCode: row.productCode,
  productCodes: row.productCodes ?? [],
  fileName: row.fileName,
  mediaType: row.mediaType,
  byteSize: row.byteSize,
  sha256: row.sha256,
  status:
    row.status === DocumentStatus.STORED
      ? DocumentUploadStatus.UPLOADED
      : DocumentUploadStatus.UPLOAD_PENDING,
  policyVersionId: row.type === DocumentType.POLICY ? row.id : null,
  createdAt: row.createdAt,
  storedAt: row.storedAt,
  processingStatus: row.processingStatus ?? "not_started",
});

export interface DocumentContext {
  identity: Identity;
  organizationId: string;
}
export interface DocumentSelection extends DocumentContext {
  id: string;
}
export interface InitializeUploadInput extends DocumentContext {
  input: NewDocument;
  key: string;
}
export interface ListDocumentsInput extends DocumentContext {
  type: DocumentType;
  applicationId?: string;
  after?: string;
}
