import {
  TextractClient,
  StartDocumentAnalysisCommand,
  GetDocumentAnalysisCommand,
} from "@aws-sdk/client-textract";

import {
  EXTRACTION_ERRORS,
  TEXTRACT_FEATURES,
} from "@constants/extraction.constants";
import type {
  TextractService,
  TextractServiceDependencies,
  TextractStartInput,
  TextractGetInput,
} from "@src/types/extraction.types";
import { throwError } from "@utils/throw-error";

const { NOT_CONFIGURED, AWS_RETRYABLE, AWS_PERMANENT } = EXTRACTION_ERRORS;
const retryableErrors = new Set([
  "ThrottlingException",
  "LimitExceededException",
  "ProvisionedThroughputExceededException",
  "InternalServerError",
  "ServiceUnavailableException",
]);
const permanentErrors = new Set([
  "AccessDeniedException",
  "InvalidParameterException",
  "InvalidS3ObjectException",
  "UnsupportedDocumentException",
  "BadDocumentException",
  "DocumentTooLargeException",
  "IdempotentParameterMismatchException",
  "InvalidJobIdException",
  "CredentialsProviderError",
  "UnrecognizedClientException",
  "ExpiredTokenException",
  "InvalidSignatureException",
]);
const createTextractService = ({
  config,
  client: suppliedClient,
}: TextractServiceDependencies): TextractService => {
  const client =
    suppliedClient ??
    new TextractClient({
      region: config.s3Region,
      credentials: config.textractCredentials,
      maxAttempts: 2,
    });
  const requireConfiguration = () => {
    if (!config.textractEnabled || !config.s3Region || !config.s3Bucket) {
      const { code, message } = NOT_CONFIGURED;
      throwError(422, code, message);
    }
  };
  const fail = (error: unknown): never => {
    const name =
      error && typeof error === "object" && "name" in error
        ? String(error.name)
        : "";
    const status =
      error && typeof error === "object" && "$metadata" in error
        ? (error.$metadata as { httpStatusCode?: number }).httpStatusCode
        : undefined;
    if (
      !retryableErrors.has(name) &&
      (permanentErrors.has(name) ||
        (status !== undefined &&
          status >= 400 &&
          status < 500 &&
          status !== 429))
    ) {
      const { code, message } = AWS_PERMANENT;
      throwError(422, code, message);
    }
    const { code, message } = AWS_RETRYABLE;
    throwError(503, code, message);
  };
  const start = async ({
    bucket,
    key,
    clientRequestToken,
  }: TextractStartInput) => {
    requireConfiguration();
    if (bucket !== config.s3Bucket) {
      const { code, message } = AWS_PERMANENT;
      throwError(422, code, message);
    }
    let response;
    try {
      response = await client.send(
        new StartDocumentAnalysisCommand({
          DocumentLocation: { S3Object: { Bucket: bucket, Name: key } },
          FeatureTypes: [...TEXTRACT_FEATURES],
          ClientRequestToken: clientRequestToken,
        }),
        { abortSignal: AbortSignal.timeout(15000) },
      );
    } catch (error) {
      fail(error);
    }
    if (!response?.JobId) {
      const { code, message } = AWS_RETRYABLE;
      throwError(503, code, message);
    }
    return response.JobId;
  };
  const get = async ({ jobId, nextToken }: TextractGetInput) => {
    requireConfiguration();
    try {
      const response = await client.send(
        new GetDocumentAnalysisCommand({
          JobId: jobId,
          NextToken: nextToken,
          MaxResults: 1000,
        }),
        { abortSignal: AbortSignal.timeout(15000) },
      );
      return response;
    } catch (error) {
      return fail(error);
    }
  };
  return { start, get };
};
export default createTextractService;
