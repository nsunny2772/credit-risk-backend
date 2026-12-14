import type {
  BorrowerExtractionApi,
  BorrowerExtractionApiDependencies,
} from "@src/types/borrower-extraction.types";
import { throwError } from "@utils/throw-error";

const createBorrowerExtractionApi = ({
  repository,
  producer,
  storage,
}: BorrowerExtractionApiDependencies): BorrowerExtractionApi => {
  const request: BorrowerExtractionApi["request"] = async (input) => {
    if (!producer.enqueueBorrowerExtraction)
      throwError(
        503,
        "QUEUE_NOT_CONFIGURED",
        "Borrower document processing is not configured",
      );
    const payload = await repository.request(input);
    await producer.enqueueBorrowerExtraction(payload);
    return { accepted: true, runId: payload.runId };
  };
  const inspect: BorrowerExtractionApi["inspect"] = async (input) => {
    const records = await repository.inspect(input);
    const extractions = [];
    for (const record of records) {
      const download = record.normalized
        ? await storage.createPresignedDownloadUrl({
            key: record.normalized.key,
            fileName: `${record.id}.json`,
          })
        : null;
      extractions.push({
        id: record.id,
        documentId: record.documentId,
        pipelineVersion: record.pipelineVersion,
        status: record.status,
        errorCode: record.errorCode,
        sourceSha256: record.sourceSha256,
        verificationStatus: "unverified" as const,
        normalized:
          download && record.normalized
            ? { ...download, sha256: record.normalized.sha256 }
            : null,
      });
    }
    return { extractions };
  };
  return { request, inspect };
};
export default createBorrowerExtractionApi;
