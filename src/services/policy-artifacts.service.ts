import { createHash } from "node:crypto";
import { StringDecoder } from "node:string_decoder";

import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from "@aws-sdk/client-s3";
import { z } from "zod";

import {
  POLICY_ASSEMBLY,
  POLICY_ASSEMBLY_ERRORS,
} from "@constants/policy-assembly.constants";
import { POLICY_CHUNKING_ERRORS } from "@constants/policy-chunking.constants";
import { POLICY_EXTRACTION } from "@constants/policy-extraction.constants";
import { InvalidPolicyChunkingError } from "@utils/policy-chunking-error";
import type { PolicyChunkingReport } from "@src/types/policy-chunking.types";
import { InvalidPolicyAssemblyError } from "@utils/policy-assembly-error";
import { POLICY_CLASSIFICATION } from "@constants/policy-classification.constants";
import { POLICY_PROCESSING_ERRORS } from "@constants/policy-queue.constants";
import type {
  PolicyAssemblyOutputInput,
  PolicyAssemblyReport,
} from "@src/types/policy-assembly.types";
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
  pages: z.array(
    z.object({
      page: z.number().int().positive(),
      labels: z.array(z.string()),
    }),
  ),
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

const rangeResultSchema = z.object({
  schemaVersion: z.number().int(),
  documentId: z.string(),
  sourceSha256: z.string(),
  rangeIndex: z.number().int().nonnegative(),
  coreRange: z.object({
    firstPage: z.number().int().positive(),
    lastPage: z.number().int().positive(),
  }),
  pages: z.array(
    z.object({
      page: z.number().int().positive(),
      core: z.boolean(),
      text: z.string(),
      blocks: z.array(
        z
          .object({
            type: z.string(),
            lines: z
              .array(
                z
                  .object({ x: z.number(), y: z.number(), text: z.string() })
                  .passthrough(),
              )
              .optional(),
          })
          .passthrough(),
      ),
    }),
  ),
});

export const readPolicyRange = async (
  { bucket, region, sourceKey, sourceSha256 }: PolicyRangeArtifactsInput,
  index: number,
) => {
  const client = new S3Client({ region });
  try {
    const result = await client.send(
      new GetObjectCommand({
        Bucket: bucket,
        Key: rangeKey(sourceKey, sourceSha256, index),
      }),
    );
    if (
      !result.Body ||
      !result.ContentLength ||
      result.ContentLength > POLICY_EXTRACTION.MAX_RESULT_BYTES + 1024 * 1024
    )
      throw new InvalidPolicyAssemblyError(
        POLICY_ASSEMBLY_ERRORS.INVALID_RANGE,
      );
    const parsed = rangeResultSchema.safeParse(
      JSON.parse(await result.Body.transformToString()),
    );
    if (!parsed.success)
      throw new InvalidPolicyAssemblyError(
        POLICY_ASSEMBLY_ERRORS.INVALID_RANGE,
      );
    return parsed.data;
  } finally {
    client.destroy();
  }
};

export const saveAssembledPolicy = async ({
  bucket,
  region,
  key,
  pages,
}: PolicyAssemblyOutputInput) => {
  const client = new S3Client({ region });
  const hash = createHash("sha256");
  let uploadId: string | undefined;
  let completed = false;
  try {
    const upload = await client.send(
      new CreateMultipartUploadCommand({
        Bucket: bucket,
        Key: key,
        ContentType: "application/x-ndjson",
        ChecksumAlgorithm: "SHA256",
      }),
    );
    uploadId = upload.UploadId;
    if (!uploadId) throw new Error(POLICY_PROCESSING_ERRORS.PROCESSING_FAILED);
    const parts: {
      PartNumber: number;
      ETag: string;
      ChecksumSHA256: string;
    }[] = [];
    let pending: Buffer[] = [];
    let pendingBytes = 0;
    const uploadPart = async (body: Buffer) => {
      const partNumber = parts.length + 1;
      if (partNumber > POLICY_ASSEMBLY.MAX_PARTS)
        throw new Error(POLICY_PROCESSING_ERRORS.PROCESSING_FAILED);
      const part = await client.send(
        new UploadPartCommand({
          Bucket: bucket,
          Key: key,
          UploadId: uploadId,
          PartNumber: partNumber,
          Body: body,
          ChecksumAlgorithm: "SHA256",
        }),
      );
      if (!part.ETag || !part.ChecksumSHA256)
        throw new Error(POLICY_PROCESSING_ERRORS.PROCESSING_FAILED);
      parts.push({
        PartNumber: partNumber,
        ETag: part.ETag,
        ChecksumSHA256: part.ChecksumSHA256,
      });
    };
    for await (const page of pages) {
      hash.update(page);
      pending.push(page);
      pendingBytes += page.length;
      if (pendingBytes >= POLICY_ASSEMBLY.PART_BYTES) {
        const buffer = Buffer.concat(pending, pendingBytes);
        let offset = 0;
        while (buffer.length - offset >= POLICY_ASSEMBLY.PART_BYTES) {
          await uploadPart(
            buffer.subarray(offset, offset + POLICY_ASSEMBLY.PART_BYTES),
          );
          offset += POLICY_ASSEMBLY.PART_BYTES;
        }
        pending = offset < buffer.length ? [buffer.subarray(offset)] : [];
        pendingBytes = buffer.length - offset;
      }
    }
    if (pendingBytes) await uploadPart(Buffer.concat(pending, pendingBytes));
    const sha256 = hash.digest("hex");
    try {
      await client.send(
        new CompleteMultipartUploadCommand({
          Bucket: bucket,
          Key: key,
          UploadId: uploadId,
          MultipartUpload: { Parts: parts },
          IfNoneMatch: "*",
        }),
      );
      completed = true;
    } catch (error) {
      if (!(error instanceof Error) || error.name !== "PreconditionFailed")
        throw error;
      const existing = await client.send(
        new GetObjectCommand({ Bucket: bucket, Key: key }),
      );
      const existingHash = createHash("sha256");
      if (!existing.Body) throw error;
      for await (const chunk of existing.Body as AsyncIterable<Uint8Array>)
        existingHash.update(chunk);
      if (existingHash.digest("hex") !== sha256) throw error;
    }
    return sha256;
  } finally {
    if (uploadId && !completed) {
      await client
        .send(
          new AbortMultipartUploadCommand({
            Bucket: bucket,
            Key: key,
            UploadId: uploadId,
          }),
        )
        .catch(() => undefined);
    }
    client.destroy();
  }
};

export const savePolicyAssemblyReport = async (
  { bucket, region, sourceKey, sourceSha256 }: PolicyRangeArtifactsInput,
  report: PolicyAssemblyReport,
) => {
  const key = directory(sourceKey) + "assembly-v1-" + sourceSha256 + ".json";
  await savePolicyArtifact({
    bucket,
    region,
    key,
    body: JSON.stringify(report),
  });
};

export const readPolicyChunkSource = async function* ({
  bucket,
  region,
  sourceKey,
  sourceSha256,
}: PolicyRangeArtifactsInput) {
  const client = new S3Client({ region });
  try {
    const key = directory(sourceKey) + "assembly-v1-" + sourceSha256 + ".json";
    const reportObject = await client.send(
      new GetObjectCommand({ Bucket: bucket, Key: key }),
    );
    if (!reportObject.Body)
      throw new InvalidPolicyChunkingError(
        POLICY_CHUNKING_ERRORS.INVALID_SOURCE,
      );
    const parsed = assemblyReportSchema.safeParse(
      JSON.parse(await reportObject.Body.transformToString()),
    );
    if (!parsed.success)
      throw new InvalidPolicyChunkingError(
        POLICY_CHUNKING_ERRORS.INVALID_SOURCE,
      );
    const report = parsed.data;
    const expectedKey =
      directory(sourceKey) + "assembled-v1-" + sourceSha256 + ".jsonl";
    if (
      report.sourceSha256 !== sourceSha256 ||
      report.artifactKey !== expectedKey
    )
      throw new InvalidPolicyChunkingError(
        POLICY_CHUNKING_ERRORS.INVALID_SOURCE,
      );
    const object = await client.send(
      new GetObjectCommand({ Bucket: bucket, Key: expectedKey }),
    );
    if (!object.Body)
      throw new InvalidPolicyChunkingError(
        POLICY_CHUNKING_ERRORS.INVALID_SOURCE,
      );
    const hash = createHash("sha256");
    const decoder = new StringDecoder("utf8");
    let pending = "";
    let count = 0;
    for await (const bytes of object.Body as AsyncIterable<Uint8Array>) {
      hash.update(bytes);
      pending += decoder.write(Buffer.from(bytes));
      let newline = pending.indexOf("\n");
      while (newline >= 0) {
        const line = pending.slice(0, newline);
        pending = pending.slice(newline + 1);
        let value: unknown;
        try {
          value = JSON.parse(line);
        } catch {
          throw new InvalidPolicyChunkingError(
            POLICY_CHUNKING_ERRORS.INVALID_SOURCE,
          );
        }
        const page = chunkSourcePageSchema.safeParse(value);
        if (!page.success || page.data.page !== ++count)
          throw new InvalidPolicyChunkingError(
            POLICY_CHUNKING_ERRORS.INVALID_SOURCE,
          );
        yield { page: page.data, report };
        newline = pending.indexOf("\n");
      }
    }
    pending += decoder.end();
    if (
      pending.trim() ||
      count !== report.pageCount ||
      hash.digest("hex") !== report.artifactSha256
    )
      throw new InvalidPolicyChunkingError(
        POLICY_CHUNKING_ERRORS.INVALID_SOURCE,
      );
  } finally {
    client.destroy();
  }
};

const assemblyReportSchema = z.object({
  schemaVersion: z.literal(1),
  documentId: z.string(),
  sourceSha256: z.string(),
  pageCount: z.number().int().positive(),
  artifactKey: z.string(),
  artifactSha256: z.string().regex(/^[a-f0-9]{64}$/),
});

const chunkSourcePageSchema = z.object({
  page: z.number().int().positive(),
  text: z.string(),
  blocks: z.array(
    z.object({
      type: z.string(),
      lines: z.array(z.object({ text: z.string() })).optional(),
    }),
  ),
});

export const savePolicyChunkingReport = async (
  { bucket, region, sourceKey, sourceSha256 }: PolicyRangeArtifactsInput,
  report: PolicyChunkingReport,
) => {
  const key = directory(sourceKey) + "chunking-v1-" + sourceSha256 + ".json";
  await savePolicyArtifact({
    bucket,
    region,
    key,
    body: JSON.stringify(report),
  });
};
