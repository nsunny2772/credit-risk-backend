import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

import { POLICY_PROCESSING_ERRORS } from "@constants/policy-queue.constants";
import type { SavePolicyManifestInput } from "@src/types/policy-classification.types";

export const savePolicyManifest = async ({
  bucket,
  region,
  sourceKey,
  manifest,
}: SavePolicyManifestInput) => {
  const client = new S3Client({ region });
  const directory = sourceKey.slice(0, sourceKey.lastIndexOf("/") + 1);
  const key = directory + "inspection-v1-" + manifest.sourceSha256 + ".json";
  const content = JSON.stringify(manifest);
  try {
    try {
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: content,
          ContentType: "application/json",
          IfNoneMatch: "*",
        }),
      );
    } catch (error) {
      if (!(error instanceof Error) || error.name !== "PreconditionFailed")
        throw error;
      const existing = await client.send(
        new GetObjectCommand({ Bucket: bucket, Key: key }),
      );
      if ((await existing.Body?.transformToString()) !== content) throw error;
    }
  } catch (error) {
    throw new Error(POLICY_PROCESSING_ERRORS.PROCESSING_FAILED, {
      cause: error,
    });
  } finally {
    client.destroy();
  }
  return key;
};
