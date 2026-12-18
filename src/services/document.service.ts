import { DOCUMENT_ERRORS } from "@constants/document-errors.constants";
import { DocumentType } from "@constants/document.constants";
import type { PolicyDocumentService } from "@services/policy-document.service";
import type {
  CompleteDocumentUploadInput,
  DocumentUploadInput,
} from "@src/types/document.types";
import { throwError } from "@utils/throw-error";

const createDocumentService = (policyService: PolicyDocumentService) => {
  const listDocuments = async (type: string) => {
    switch (type) {
      case DocumentType.POLICY:
        return policyService.listPolicyDocuments();
      default: {
        const { code, message } = DOCUMENT_ERRORS.UNSUPPORTED_DOCUMENT_TYPE;
        throwError(400, code, message);
      }
    }
  };
  const uploadDocument = async ({ type, metadata }: DocumentUploadInput) => {
    switch (type) {
      case DocumentType.POLICY:
        return policyService.uploadPolicyDocument({ metadata });
      default: {
        const { code, message } = DOCUMENT_ERRORS.UNSUPPORTED_DOCUMENT_TYPE;
        throwError(400, code, message);
      }
    }
  };
  const completeDocumentUpload = async ({
    type,
    documentId,
  }: CompleteDocumentUploadInput) => {
    switch (type) {
      case DocumentType.POLICY:
        return policyService.completePolicyDocumentUpload(documentId);
      default: {
        const { code, message } = DOCUMENT_ERRORS.UNSUPPORTED_DOCUMENT_TYPE;
        throwError(400, code, message);
      }
    }
  };
  const retryDocument = async ({
    type,
    documentId,
  }: CompleteDocumentUploadInput) => {
    switch (type) {
      case DocumentType.POLICY:
        return policyService.retryPolicyDocument(documentId);
      default: {
        const { code, message } = DOCUMENT_ERRORS.UNSUPPORTED_DOCUMENT_TYPE;
        throwError(400, code, message);
      }
    }
  };
  return {
    listDocuments,
    uploadDocument,
    completeDocumentUpload,
    retryDocument,
  };
};

export type DocumentService = ReturnType<typeof createDocumentService>;
export default createDocumentService;
