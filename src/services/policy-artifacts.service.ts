import { createHash } from "node:crypto";

import {
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { z } from "zod";

import { POLICY_CLASSIFICATION } from "@constants/policy-classification.constants";
import { POLICY_PROCESSING_ERRORS } from "@constants/policy-queue.constants";
import type { SavePolicyManifestInput } from "@src/types/policy-classification.types";
import type { PolicyInspectionManifest } from "@src/types/policy-classification.types";
import type {
  PolicyRangeArtifactsInput,
  PolicyRangeResult,
  SavePolicyArtifactInput,
} from "@src/types/policy-extraction.types";

const manifestSchema = z.object({
  schemaVersion: z.number(),
  documentId: z.string(),
  sourceSha256: z.string(),
  pageCount: z.number().int().positive(),
  ranges: z.array(
    z.object({
      firstPage: z.number().int().positive(),
      lastPage: z.number().int().positive(),
    }),
  ),
});

const directory = (sourceKey: string) =>
  sourceKey.slice(0, sourceKey.lastIndexOf("/") + 1);
const rangePrefix = (sourceKey: string, sha256: string) =>
  directory(sourceKey) + "extraction-v1-" + sha256 + "/";
const rangeKey = (sourceKey: string, sha256: string, index: number) =>
  rangePrefix(sourceKey, sha256) + "range-" + index + ".json";

export const readPolicyInspectionManifest = async ({
  bucket,
  region,
  sourceKey,
  sourceSha256,
}: PolicyRangeArtifactsInput): Promise<z.infer<typeof manifestSchema>> => {
  const client = new S3Client({ region });
  try {
    const result = await client.send(
      new GetObjectCommand({
        Bucket: bucket,
        Key: directory(sourceKey) + "inspection-v1-" + sourceSha256 + ".json",
      }),
    );
    const parsed = manifestSchema.parse(
      JSON.parse(await result.Body!.transformToString()),
    );
    return parsed;
  } finally {
    client.destroy();
  }
};

export const validatePolicyRanges = (
  manifest: Pick<PolicyInspectionManifest, "pageCount" | "ranges">,
) => {
  let next = 1;
  for (const range of manifest.ranges) {
    if (
      range.firstPage !== next ||
      range.lastPage < next ||
      range.lastPage > manifest.pageCount ||
      range.lastPage !==
        Math.min(
          manifest.pageCount,
          next + POLICY_CLASSIFICATION.RANGE_PAGES - 1,
        )
    )
      return false;
    next = range.lastPage + 1;
  }
  return next === manifest.pageCount + 1;
};

export const listCompletedPolicyRanges = async ({
  bucket,
  region,
  sourceKey,
  sourceSha256,
}: PolicyRangeArtifactsInput) => {
  const client = new S3Client({ region });
  const prefix = rangePrefix(sourceKey, sourceSha256);
  const completed = new Set<number>();
  let token: string | undefined;
  try {
    do {
      const result = await client.send(
        new ListObjectsV2Command({
          Bucket: bucket,
          Prefix: prefix,
          ContinuationToken: token,
        }),
      );
      for (const object of result.Contents ?? []) {
        const match = object.Key?.slice(prefix.length).match(
          /^range-(\d+)\.json$/,
        );
        if (match) completed.add(Number(match[1]));
      }
      token = result.NextContinuationToken;
    } while (token);
    return completed;
  } finally {
    client.destroy();
  }
};

const savePolicyArtifact = async ({
  bucket,
  region,
  key,
  body,
}: SavePolicyArtifactInput) => {
  const client = new S3Client({ region });
  const checksum = createHash("sha256").update(body).digest("base64");
  try {
    try {
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: body,
          ContentType: "application/json",
          ChecksumSHA256: checksum,
          IfNoneMatch: "*",
        }),
      );
    } catch (error) {
      if (!(error instanceof Error) || error.name !== "PreconditionFailed")
        throw error;
      const existing = await client.send(
        new GetObjectCommand({ Bucket: bucket, Key: key }),
      );
      if (
        createHash("sha256")
          .update(await existing.Body!.transformToByteArray())
          .digest("base64") !== checksum
      )
        throw new Error(POLICY_PROCESSING_ERRORS.PROCESSING_FAILED, {
          cause: error,
        });
    }
  } finally {
    client.destroy();
  }
};

export const savePolicyManifest = async ({
  bucket,
  region,
  sourceKey,
  manifest,
}: SavePolicyManifestInput) => {
  const key =
    directory(sourceKey) + "inspection-v1-" + manifest.sourceSha256 + ".json";
  await savePolicyArtifact({
    bucket,
    region,
    key,
    body: JSON.stringify(manifest),
  });
  return key;
};

export const savePolicyRange = async (
  { bucket, region, sourceKey, sourceSha256 }: PolicyRangeArtifactsInput,
  result: PolicyRangeResult,
) => {
  const key = rangeKey(sourceKey, sourceSha256, result.rangeIndex);
  await savePolicyArtifact({
    bucket,
    region,
    key,
    body: JSON.stringify(result),
  });
};
