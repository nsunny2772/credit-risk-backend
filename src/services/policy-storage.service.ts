import {
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

import { DOCUMENT_ERRORS } from "@constants/document-errors.constants";
import type {
  PolicyDocumentStorage,
  PolicyUploadLocation,
} from "@src/types/policy-document.types";
import { throwError } from "@utils/throw-error";

const createPolicyStorage = (
  bucket: string,
  region: string,
): PolicyDocumentStorage => {
  const client =
    bucket && region
      ? new S3Client({ region, requestChecksumCalculation: "WHEN_REQUIRED" })
      : undefined;

  const requireClient = (): S3Client => {
    if (!client) {
      const { code, message } = DOCUMENT_ERRORS.STORAGE_NOT_CONFIGURED;
      throwError(503, code, message);
    }
    return client;
  };

  const createUploadUrl = async ({
    key,
    fileSize,
    sha256,
  }: PolicyUploadLocation) => {
    const s3 = requireClient();
    try {
      const command = new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        ContentType: "application/pdf",
        ContentLength: fileSize,
        ChecksumSHA256: Buffer.from(sha256, "hex").toString("base64"),
        IfNoneMatch: "*",
      });
      const url = await getSignedUrl(s3, command, {
        expiresIn: 300,
        signableHeaders: new Set([
          "content-type",
          "content-length",
          "if-none-match",
        ]),
        unhoistableHeaders: new Set(["x-amz-checksum-sha256"]),
      });
      return url;
    } catch {
      const { code, message } = DOCUMENT_ERRORS.UPLOAD_URL_FAILED;
      throwError(503, code, message);
    }
  };

  const verifyUpload = async ({
    key,
    fileSize,
    sha256,
  }: PolicyUploadLocation) => {
    const s3 = requireClient();
    let valid: boolean;
    try {
      const head = await s3.send(
        new HeadObjectCommand({
          Bucket: bucket,
          Key: key,
          ChecksumMode: "ENABLED",
        }),
      );
      valid =
        head.ContentLength === fileSize &&
        head.ContentType === "application/pdf" &&
        head.ChecksumSHA256 === Buffer.from(sha256, "hex").toString("base64");
      if (valid) {
        const prefix = await s3.send(
          new GetObjectCommand({
            Bucket: bucket,
            Key: key,
            Range: "bytes=0-4",
          }),
        );
        const bytes = await prefix.Body?.transformToByteArray();
        valid = Boolean(
          bytes && Buffer.from(bytes).equals(Buffer.from("%PDF-")),
        );
      }
    } catch {
      valid = false;
    }
    if (!valid) {
      const { code, message } = DOCUMENT_ERRORS.UPLOAD_NOT_READY;
      throwError(409, code, message);
    }
  };

  return { bucket, createUploadUrl, verifyUpload };
};

export default createPolicyStorage;
