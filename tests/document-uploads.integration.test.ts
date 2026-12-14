import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import express from "express";
import { v4 as uuid } from "uuid";

import { loadConfig } from "@config";
import { createDatabase } from "@connection/database";
import { errorHandler } from "@middlewares/error-handler";
import createApplicationRepository from "@repositories/application.repository";
import { createDocumentUploadRoutes } from "@routes/document-upload.routes";
import type { ObjectMetadata } from "@src/types/storage.types";
import type { DocumentStorage } from "@services/s3-storage.service";
import { withServer } from "@tests/http-test-server";

const url = process.env.UNDERWRITING_TEST_DATABASE_URL;
(url ? describe : describe.skip)(
  "real tenant-scoped uploads with an explicit S3 storage double",
  function () {
    this.timeout(20000);
    it("preserves originals, recovers a partial failure, detects duplicates and denies cross-tenant requests", async () => {
      const address = new URL(url!);
      assert.ok(
        ["localhost", "127.0.0.1"].includes(address.hostname) &&
          address.pathname.startsWith("/underwriting_test_"),
      );
      const database = createDatabase(url!);
      const applications = createApplicationRepository(database);
      const user = { subject: "upload-owner-" + uuid() },
        foreign = { subject: "foreign-owner-" + uuid() };
      const a = await applications.createOrganization({
          identity: user,
          name: "Upload Bank A",
        }),
        b = await applications.createOrganization({
          identity: foreign,
          name: "Upload Bank B",
        });
      const input = {
        borrowerName: "Synthetic borrower",
        borrowerType: "company" as const,
        productCode: "SME",
        requestedAmountPaise: "10000",
        termMonths: 12,
        purpose: "Synthetic test",
        currency: "INR" as const,
      };
      await applications.create({
        identity: user,
        organizationId: a.id,
        input: input,
        requestKey: uuid(),
      });
      await applications.create({
        identity: foreign,
        organizationId: b.id,
        input: input,
        requestKey: uuid(),
      });
      const body = Buffer.from("%PDF-1.7\nSynthetic original\n%%EOF");
      const sha256 = createHash("sha256").update(body).digest("hex");
      const objects = new Map<string, ObjectMetadata>();
      const uploads = new Map<
        string,
        {
          key: string;
          metadata: ObjectMetadata;
        }
      >();
      let downloads = 0;
      const storage: DocumentStorage = {
        configured: true,
        writeObject: async () => undefined,
        namespace: "explicit-test-s3/private-bucket",
        createPresignedUploadUrl: async (input) => {
          uploads.set(input.metadata.documentid!, {
            key: input.key,
            metadata: {
              byteSize: input.byteSize,
              contentType: input.contentType,
              checksumSha256: Buffer.from(input.sha256, "hex").toString(
                "base64",
              ),
              metadata: input.metadata,
            },
          });
          return {
            url: "https://example.test/signed-put",
            headers: { "Content-Type": input.contentType },
            expiresIn: 600,
          };
        },
        getObjectMetadata: async (key) => objects.get(key),
        objectExists: async (key) => objects.has(key),
        readObject: async () => body,
        deleteObject: async (key) => {
          objects.delete(key);
        },
        createPresignedDownloadUrl: async () => {
          downloads++;
          return {
            url: "https://example.test/private-test-link",
            expiresAt: new Date(Date.now() + 60000).toISOString(),
          };
        },
      };
      const app = express();
      app.use(express.json());
      app.use((request, response, next) => {
        response.locals.identity =
          request.header("Authorization") === "Bearer foreign" ? foreign : user;
        next();
      });
      app.use(
        "/organizations/:organizationId/documents",
        createDocumentUploadRoutes({
          database,
          config: loadConfig({}),
          storage,
          producer: {
            enqueuePolicyDocument: async () => undefined,
            close: async () => undefined,
          },
        }),
      );
      app.use(errorHandler);
      try {
        await withServer(app, async (base) => {
          const path = `${base}/organizations/${a.id}/documents`;
          const metadata = {
            type: "policy",
            documentType: "policy",
            title: "Synthetic policy",
            policyKey: "SME",
            policyVersion: "test-v1",
            productCode: "SME",
            fileName: "policy.pdf",
            mediaType: "application/pdf",
            byteSize: body.length,
            sha256,
          };
          const key = uuid();
          const reserve = () =>
            fetch(path, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "Idempotency-Key": key,
              },
              body: JSON.stringify(metadata),
            });
          let response = await reserve();
          assert.equal(response.status, 201);
          const document = await response.json();
          assert.equal(document.objectKey, undefined);
          assert.equal(document.status, "UPLOAD_PENDING");
          assert.equal(document.policyVersionId, document.id);
          assert.equal(document.upload.expiresIn, 600);
          assert.equal((await (await reserve()).json()).id, document.id);
          const complete = () =>
            fetch(path + "/" + document.id + "/complete", { method: "POST" });
          assert.equal((await complete()).status, 409);
          const object = uploads.get(document.id)!;
          assert.match(object.key, new RegExp(`^tenants/${a.id}/policies/`));
          objects.set(object.key, { ...object.metadata, byteSize: 1 });
          assert.equal((await complete()).status, 409);
          objects.set(object.key, {
            ...object.metadata,
            metadata: { ...object.metadata.metadata, documentid: uuid() },
          });
          assert.equal((await complete()).status, 409);
          objects.set(object.key, object.metadata);
          response = await complete();
          assert.equal(response.status, 200);
          const stored = await response.json();
          assert.equal(stored.status, "UPLOADED");
          assert.equal((await complete()).status, 200);
          assert.equal((await (await reserve()).json()).upload, null);
          assert.equal(
            (
              await fetch(path + "/" + document.id + "/content", {
                method: "PUT",
                headers: { "Content-Type": "application/octet-stream" },
                body,
              })
            ).status,
            404,
          );
          assert.equal(
            (
              await fetch(
                `${base}/organizations/${b.id}/documents/${document.id}/complete`,
                {
                  method: "POST",
                  headers: { Authorization: "Bearer foreign" },
                },
              )
            ).status,
            404,
          );
          for (const invalid of [
            { ...metadata, mediaType: "text/plain" },
            { ...metadata, byteSize: 20971521 },
            { ...metadata, fileName: "policy.exe" },
          ]) {
            assert.equal(
              (
                await fetch(path, {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                    "Idempotency-Key": uuid(),
                  },
                  body: JSON.stringify(invalid),
                })
              ).status,
              400,
            );
          }
          response = await fetch(path + "?type=policy");
          assert.equal(response.status, 200);
          assert.equal((await response.json()).attachments.length, 1);
          assert.equal(
            (
              await fetch(path, {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  "Idempotency-Key": uuid(),
                },
                body: JSON.stringify(metadata),
              })
            ).status,
            409,
          );
          response = await fetch(path + "/" + document.id + "/download");
          assert.equal(response.status, 200);
          assert.equal(downloads, 1);
          response = await fetch(
            `${base}/organizations/${b.id}/documents/${document.id}/download`,
            { headers: { Authorization: "Bearer foreign" } },
          );
          assert.equal(response.status, 404);
          assert.equal(downloads, 1);
          response = await fetch(
            `${base}/organizations/${b.id}/documents?type=policy`,
          );
          assert.equal(response.status, 403);
          response = await fetch(path, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Idempotency-Key": uuid(),
            },
            body: JSON.stringify({ ...metadata, policyVersion: "2" }),
          });
          assert.equal(response.status, 201);
          const pending = await response.json();
          assert.equal(
            (await fetch(path + "/" + pending.id + "/download")).status,
            409,
          );
          await database.transaction(async (db) => {
            await db.query(
              "SELECT set_config('app.user_id',$1,true),set_config('app.tenant_id',$2,true)",
              [user.subject, a.id],
            );
            const versions = await db.query(
              "SELECT id,status FROM underwriting.policy_versions WHERE organization_id=$1 AND id=$2",
              [a.id, document.id],
            );
            assert.equal(versions.rows[0]!.status, "draft");
          });
          await database.transaction(async (db) => {
            await db.query(
              "SELECT set_config('app.user_id',$1,true),set_config('app.tenant_id',$2,true)",
              [user.subject, a.id],
            );
            await assert.rejects(
              db.query(
                "UPDATE underwriting.documents SET status='stored',stored_at=now() WHERE organization_id=$1 AND id=$2",
                [a.id, document.id],
              ),
              /immutable/,
            );
          });
          assert.equal(
            (await database.query("SELECT id FROM underwriting.documents")).rows
              .length,
            0,
          );
        });
      } finally {
        await database.close();
      }
    });
  },
);
