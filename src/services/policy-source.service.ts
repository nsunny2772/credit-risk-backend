import { createHash } from "node:crypto";

import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";

import { MAX_POLICY_FILE_SIZE } from "@constants/document.constants";
import { POLICY_PROCESSING_ERRORS } from "@constants/policy-queue.constants";
import type { PolicyDocument } from "@models/policy-document.model";

export const readPolicySource = async (
  document: PolicyDocument,
  bucket: string,
  region: string,
) => {
  if (
    !bucket ||
    !region ||
    document.storageBucket !== bucket ||
    !document.fileSize ||
    document.fileSize > MAX_POLICY_FILE_SIZE
  )
    throw new Error(POLICY_PROCESSING_ERRORS.SOURCE_UNAVAILABLE);
  const client = new S3Client({ region });
  try {
    const result = await client.send(
      new GetObjectCommand({
        Bucket: bucket,
        Key: document.storageKey,
        Range: "bytes=0-" + MAX_POLICY_FILE_SIZE,
      }),
    );
    const content = await result.Body?.transformToByteArray();
    if (!content || content.length !== document.fileSize)
      throw new Error(POLICY_PROCESSING_ERRORS.SOURCE_UNAVAILABLE);
    const buffer = Buffer.from(content);
    if (createHash("sha256").update(buffer).digest("hex") !== document.sha256)
      throw new Error(POLICY_PROCESSING_ERRORS.SOURCE_UNAVAILABLE);
    return buffer;
  } catch {
    throw new Error(POLICY_PROCESSING_ERRORS.SOURCE_UNAVAILABLE);
  } finally {
    client.destroy();
  }
};
