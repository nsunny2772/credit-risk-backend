import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

import type {
  ObjectStorageService,
  UploadObjectInput,
  S3StorageDependencies,
  ReadObjectInput,
  WriteObjectInput,
  DownloadObjectInput,
} from "@src/types/storage.types";
import { AppError } from "@utils/app-error";

export type DocumentStorage = ObjectStorageService;
const createS3Storage = ({
  config,
  client: suppliedClient,
}: S3StorageDependencies): ObjectStorageService => {
  const configured = Boolean(config.s3Region && config.s3Bucket);
  const namespace = `aws-s3/${config.s3Region}/${config.s3Bucket}`;
  const client =
    suppliedClient ??
    (configured
      ? new S3Client({
          region: config.s3Region,
          credentials: config.s3Credentials,
          maxAttempts: 2,
        })
      : undefined);
  const requireClient = () => {
    if (!configured || !client)
      throw new AppError(
        503,
        "STORAGE_NOT_CONFIGURED",
        "Document storage is not configured",
      );
    return client;
  };
  const unavailable = () =>
    new AppError(
      503,
      "STORAGE_UNAVAILABLE",
      "Document storage is temporarily unavailable",
    );
  const createPresignedUploadUrl = async (input: UploadObjectInput) => {
    const store = requireClient();
    const headers = {
      "Content-Type": input.contentType,
      "If-None-Match": "*",
      "x-amz-checksum-sha256": Buffer.from(input.sha256, "hex").toString(
        "base64",
      ),
      ...Object.fromEntries(
        Object.entries(input.metadata).map(([key, value]) => [
          `x-amz-meta-${key}`,
          value,
        ]),
      ),
    };
    try {
      const url = await getSignedUrl(
        store,
        new PutObjectCommand({
          Bucket: config.s3Bucket,
          Key: input.key,
          ContentType: input.contentType,
          ContentLength: input.byteSize,
          IfNoneMatch: "*",
          ChecksumSHA256: headers["x-amz-checksum-sha256"],
          Metadata: input.metadata,
        }),
        {
          expiresIn: config.s3UploadExpirySeconds,
          signableHeaders: new Set(
            Object.keys(headers).map((key) => key.toLowerCase()),
          ),
          unhoistableHeaders: new Set(
            Object.keys(headers)
              .map((key) => key.toLowerCase())
              .filter((key) => key.startsWith("x-amz-")),
          ),
        },
      );
      return { url, headers, expiresIn: config.s3UploadExpirySeconds };
    } catch {
      throw unavailable();
    }
  };
  const getObjectMetadata = async (key: string) => {
    const store = requireClient();
    try {
      const object = await store.send(
        new HeadObjectCommand({
          Bucket: config.s3Bucket,
          Key: key,
          ChecksumMode: "ENABLED",
        }),
        { abortSignal: AbortSignal.timeout(15000) },
      );
      return {
        byteSize: object.ContentLength ?? -1,
        contentType: object.ContentType ?? "",
        checksumSha256: object.ChecksumSHA256,
        metadata: object.Metadata ?? {},
      };
    } catch (error) {
      if (
        error &&
        typeof error === "object" &&
        "$metadata" in error &&
        (error.$metadata as { httpStatusCode?: number }).httpStatusCode === 404
      )
        return undefined;
      throw unavailable();
    }
  };
  const objectExists = async (key: string) =>
    Boolean(await getObjectMetadata(key));
  const createPresignedDownloadUrl = async ({
    key,
    fileName,
    disposition = "attachment",
  }: DownloadObjectInput) => {
    const store = requireClient();
    try {
      const url = await getSignedUrl(
        store,
        new GetObjectCommand({
          Bucket: config.s3Bucket,
          Key: key,
          ResponseContentDisposition: `${disposition}; filename="document"; filename*=UTF-8''${encodeURIComponent(fileName).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16)}`)}`,
          ResponseCacheControl: "private, no-store",
        }),
        { expiresIn: config.s3DownloadExpirySeconds },
      );
      return {
        url,
        expiresAt: new Date(
          Date.now() + config.s3DownloadExpirySeconds * 1000,
        ).toISOString(),
      };
    } catch {
      throw unavailable();
    }
  };
  const readObject = async ({ key, maxBytes }: ReadObjectInput) => {
    const store = requireClient();
    let body;
    try {
      const response = await store.send(
        new GetObjectCommand({ Bucket: config.s3Bucket, Key: key }),
        { abortSignal: AbortSignal.timeout(30000) },
      );
      body = response.Body;
      if (!body || (response.ContentLength ?? maxBytes + 1) > maxBytes)
        throw new Error("Invalid object size");
      const chunks: Buffer[] = [];
      let bytes = 0;
      for await (const chunk of body as AsyncIterable<Uint8Array>) {
        bytes += chunk.length;
        if (bytes > maxBytes) throw new Error("Object exceeds reserved size");
        chunks.push(Buffer.from(chunk));
      }
      const result = Buffer.concat(chunks);
      return result;
    } catch {
      throw unavailable();
    } finally {
      if (body && "destroy" in body && typeof body.destroy === "function")
        body.destroy();
    }
  };
  const writeObject = async ({
    key,
    body,
    byteSize,
    contentType,
    sha256,
    metadata,
  }: WriteObjectInput) => {
    const store = requireClient();
    try {
      await store.send(
        new PutObjectCommand({
          Bucket: config.s3Bucket,
          Key: key,
          Body: body,
          ContentLength: byteSize,
          ContentType: contentType,
          ChecksumSHA256: Buffer.from(sha256, "hex").toString("base64"),
          Metadata: { ...metadata, sha256 },
          IfNoneMatch: "*",
        }),
        { abortSignal: AbortSignal.timeout(15000) },
      );
    } catch (error) {
      if (
        error &&
        typeof error === "object" &&
        "$metadata" in error &&
        (error.$metadata as { httpStatusCode?: number }).httpStatusCode === 412
      ) {
        const existing = await getObjectMetadata(key);
        if (
          existing?.byteSize === byteSize &&
          existing.contentType === contentType &&
          existing.metadata.sha256 === sha256
        )
          return;
      }
      throw unavailable();
    }
  };
  const deleteObject = async (key: string) => {
    const store = requireClient();
    try {
      await store.send(
        new DeleteObjectCommand({ Bucket: config.s3Bucket, Key: key }),
        { abortSignal: AbortSignal.timeout(15000) },
      );
    } catch {
      throw unavailable();
    }
  };
  return {
    configured,
    namespace,
    createPresignedUploadUrl,
    createPresignedDownloadUrl,
    getObjectMetadata,
    objectExists,
    deleteObject,
    readObject,
    writeObject,
  };
};
export default createS3Storage;
