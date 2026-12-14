import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { Readable } from "node:stream";

import { S3Client } from "@aws-sdk/client-s3";

import { loadConfig } from "@config";
import { documentSchema } from "@models/document.model";
import createS3Storage from "@services/s3-storage.service";
import {
  buildPolicyDocumentKey,
  buildExtractionArtifactKey,
  buildApplicationDocumentKey,
  buildAssessmentReportKey,
} from "@utils/storage-key";

const tenant = "4c7bc592-bab3-47c9-bf11-e606b2ca2c81";
const document = "2aab3805-bbea-4500-8785-39fb86aa3789";
describe("generic S3 presigning with an explicit SDK transport double", () => {
  it("stores policy versions and extraction artifacts without a tenant prefix", () => {
    assert.equal(
      buildPolicyDocumentKey({ policyId: document, versionId: tenant }),
      `policies/${document}/versions/${tenant}/original.pdf`,
    );
    assert.notEqual(
      buildPolicyDocumentKey({ policyId: document, versionId: tenant }),
      buildPolicyDocumentKey({ policyId: document, versionId: document }),
    );
    for (const artifact of ["raw", "normalized"] as const) {
      assert.equal(
        buildExtractionArtifactKey({
          policyId: document,
          policyVersionId: tenant,
          pipelineVersion: "policy-textract-v1",
          sha256: "a".repeat(64),
          artifact,
        }),
        `policies/${document}/versions/${tenant}/extractions/policy-textract-v1/${artifact}-${"a".repeat(64)}.json`,
      );
      assert.throws(() =>
        buildExtractionArtifactKey({
          policyId: document,
          policyVersionId: tenant,
          pipelineVersion: "../escape",
          sha256: "a".repeat(64),
          artifact,
        }),
      );
    }
  });
  it("signs a constrained PUT without transmitting bytes, supports HEAD, GET and deletion", async () => {
    const operations: string[] = [];
    const client = new S3Client({
      region: "ap-south-1",
      credentials: {
        accessKeyId: "fixture",
        secretAccessKey: "fixture-secret",
      },
      requestHandler: {
        handle: async (request: { method: string }) => {
          operations.push(request.method);
          return {
            response: {
              statusCode: 200,
              headers: {
                "content-length": "42",
                "content-type": "application/pdf",
                "x-amz-meta-documentid": document,
                "x-amz-checksum-sha256": createHash("sha256")
                  .update(Buffer.alloc(42))
                  .digest("base64"),
              },
              body: Readable.from(
                request.method === "GET" ? [Buffer.alloc(42)] : [],
              ),
            },
          };
        },
      },
    });
    try {
      const store = createS3Storage({
        config: loadConfig({
          AWS_REGION: "ap-south-1",
          S3_DOCUMENT_BUCKET: "private-fixture",
        }),
        client,
      });
      const key = buildPolicyDocumentKey({
        policyId: document,
        versionId: document,
      });
      const signed = await store.createPresignedUploadUrl({
        key,
        contentType: "application/pdf",
        byteSize: 42,
        sha256: "a".repeat(64),
        metadata: { documentid: document, organizationid: tenant },
      });
      assert.deepEqual(operations, []);
      const url = new URL(signed.url);
      assert.equal(url.searchParams.get("X-Amz-Expires"), "600");
      const headers = url.searchParams.get("X-Amz-SignedHeaders")!;
      for (const name of [
        "content-type",
        "content-length",
        "if-none-match",
        "x-amz-checksum-sha256",
        "x-amz-meta-documentid",
        "x-amz-meta-organizationid",
      ])
        assert.ok(headers.split(";").includes(name), name);
      assert.equal(signed.headers["If-None-Match"], "*");
      const legacyKey = `tenants/${tenant}/policies/${document}/versions/${document}/original.pdf`;
      const legacyDownload = await store.createPresignedDownloadUrl({
        key: legacyKey,
        fileName: "original.pdf",
      });
      assert.equal(new URL(legacyDownload.url).pathname, `/${legacyKey}`);

      assert.equal((await store.getObjectMetadata(key))?.byteSize, 42);
      assert.equal(await store.objectExists(key), true);
      const download = new URL(
        (
          await store.createPresignedDownloadUrl({
            key,
            fileName: 'a " quoted.pdf',
          })
        ).url,
      );
      assert.equal(download.searchParams.get("X-Amz-Expires"), "60");
      assert.match(
        download.searchParams.get("response-content-disposition")!,
        /^attachment/,
      );
      const inline = await store.createPresignedDownloadUrl({
        key,
        fileName: "original.pdf",
        disposition: "inline",
      });
      assert.match(
        new URL(inline.url).searchParams.get("response-content-disposition") ??
          "",
        /^inline;/,
      );
      const bytes = await store.readObject({ key, maxBytes: 42 });
      assert.equal(bytes.length, 42);
      await store.deleteObject(key);
      assert.deepEqual(operations, ["HEAD", "HEAD", "GET", "DELETE"]);
    } finally {
      client.destroy();
    }
  });
  it("fails closed without configuration and validates expiration bounds", async () => {
    const store = createS3Storage({ config: loadConfig({}) });
    assert.equal(store.configured, false);
    await assert.rejects(store.getObjectMetadata("any"), /not configured/);
    assert.throws(
      () => loadConfig({ S3_PRESIGNED_UPLOAD_EXPIRY_SECONDS: "999999" }),
      /Invalid environment/,
    );
  });
  it("isolates keys and never incorporates filenames or traversal paths", () => {
    const other = "3c7bc592-bab3-47c9-bf11-e606b2ca2c81";
    assert.notEqual(
      buildPolicyDocumentKey({
        policyId: document,
        versionId: document,
      }),
      buildPolicyDocumentKey({
        policyId: other,
        versionId: document,
      }),
    );
    assert.match(
      buildApplicationDocumentKey({
        tenantId: tenant,
        applicationId: document,
        documentId: document,
      }),
      /\/applications\//,
    );
    assert.match(
      buildAssessmentReportKey({ tenantId: tenant, assessmentId: document }),
      /\/reports\/.*\/report.pdf$/,
    );
    assert.throws(() =>
      buildPolicyDocumentKey({
        policyId: "../escape",
        versionId: document,
      }),
    );
    assert.equal(
      documentSchema.safeParse({
        type: "policy",
        documentType: "policy",
        title: "Policy",
        policyKey: "SME",
        policyVersion: "1",
        productCode: "SME",
        fileName: "../policy.pdf",
        mediaType: "application/pdf",
        byteSize: 42,
        sha256: "a".repeat(64),
      }).success,
      false,
    );
  });
});
