import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

import { Queue } from "bullmq";
import express from "express";
import { v4 as uuid } from "uuid";

import { loadConfig } from "@config";
import { createDatabase } from "@connection/database";
import createApplicationRepository from "@repositories/application.repository";
import createProcessingRepository from "@repositories/processing.repository";
import createPolicyChunkRepository from "@repositories/policyChunk.repository";
import createPolicyChunker from "@services/documentService/policyChunking.service";
import { createDocumentUploadRoutes } from "@routes/document-upload.routes";
import { errorHandler } from "@middlewares/error-handler";
import { policyChunkJobId } from "@src/jobs/policyChunk.job";
import createJobProducer from "@src/queues/background.queue";
import createWorkerService from "@src/workerService/worker.service";
import type {
  ObjectStorageService,
  ObjectMetadata,
} from "@src/types/storage.types";
import type { ChunkJob } from "@src/types/chunking.types";
import { createTokenCounter } from "@utils/token-counter";
import { createRedisConnection } from "@utils/redis-connection";
import { createLogger } from "@utils/logger";
import { AppError } from "@utils/app-error";
import { withServer } from "@tests/http-test-server";

const url =
  process.env.CHUNK_TEST_DATABASE_URL ??
  process.env.UNDERWRITING_TEST_DATABASE_URL;
const redisUrl = process.env.JOB_TEST_REDIS_URL;
(url && redisUrl ? describe : describe.skip)(
  "chunk persistence and independent BullMQ retry with real local PostgreSQL/Redis",
  function () {
    this.timeout(30000);
    it("chunks parsed policies automatically, preserves tenant/version ownership and replays without duplicates or Textract", async () => {
      const address = new URL(url!);
      assert.ok(["127.0.0.1", "localhost"].includes(address.hostname));
      assert.ok(
        address.pathname.startsWith("/underwriting_test_") ||
          address.pathname === "/credit_risk_underwriting",
      );
      assert.ok(
        ["127.0.0.1", "localhost"].includes(new URL(redisUrl!).hostname),
      );
      const config = loadConfig({
        REDIS_URL: redisUrl,
        JOB_QUEUE_PREFIX: "chunk-test-" + uuid(),
        JOB_BACKOFF_MS: "100",
        LOG_LEVEL: "silent",
        AWS_REGION: "us-east-1",
        S3_BUCKET: "synthetic-chunks",
        TEXTRACT_ENABLED: "true",
      });
      const database = createDatabase(url!);
      const logger = createLogger("silent");
      const identity = { subject: "chunk-synthetic-" + uuid() };
      const organizations = createApplicationRepository(database);
      const organization = await organizations.createOrganization({
        identity,
        name: "Synthetic chunk bank",
      });
      const foreign = await organizations.createOrganization({
        identity,
        name: "Other synthetic chunk bank",
      });
      const producer = createJobProducer({ config, logger });
      const observer = new Queue(config.policyQueueName, {
        prefix: config.jobQueuePrefix,
        connection: createRedisConnection({ url: redisUrl! }),
      });
      const metadata = new Map<string, ObjectMetadata>();
      const artifacts = new Map<string, Buffer>();
      let normalizedReads = 0;
      let starts = 0;
      let gets = 0;
      const storage: ObjectStorageService = {
        configured: true,
        namespace: "aws-s3/us-east-1/synthetic-chunks",
        createPresignedUploadUrl: async () => ({
          url: "https://example.test/put",
          headers: {},
          expiresIn: 60,
        }),
        createPresignedDownloadUrl: async () => ({
          url: "https://example.test/get",
          expiresAt: "",
        }),
        objectExists: async (key) => metadata.has(key),
        getObjectMetadata: async (key) => metadata.get(key),
        deleteObject: async () => undefined,
        writeObject: async ({ key, body }) => {
          artifacts.set(key, body);
        },
        readObject: async ({ key }) => {
          if (key.includes("/normalized-")) {
            normalizedReads++;
            if (normalizedReads === 1)
              throw new AppError(
                503,
                "STORAGE_UNAVAILABLE",
                "Synthetic artifact outage",
              );
          }
          const bytes = artifacts.get(key);
          assert.ok(bytes, "Only persisted extraction artifacts are read");
          return bytes;
        },
      };
      const worker = createWorkerService({
        config,
        database,
        storage,
        logger,
        textract: {
          start: async () => {
            starts++;
            return "synthetic-" + starts;
          },
          get: async () => {
            gets++;
            return {
              $metadata: {},
              JobStatus: "SUCCEEDED",
              AnalyzeDocumentModelVersion: "synthetic",
              DocumentMetadata: { Pages: 1 },
              Blocks: [
                {
                  Id: "layout",
                  BlockType: "LAYOUT_TEXT",
                  Page: 1,
                  Confidence: 99.9,
                  Geometry: {
                    BoundingBox: {
                      Left: 0.1,
                      Top: 0.1,
                      Width: 0.8,
                      Height: 0.1,
                    },
                  },
                  Relationships: [{ Type: "CHILD", Ids: ["line"] }],
                },
                {
                  Id: "line",
                  BlockType: "LINE",
                  Page: 1,
                  Confidence: 99.9,
                  Text: "Applicants SHALL NOT exceed DTI <= 40% and require 24 months of business history.",
                  Geometry: {
                    BoundingBox: {
                      Left: 0.1,
                      Top: 0.1,
                      Width: 0.8,
                      Height: 0.1,
                    },
                  },
                },
              ],
            };
          },
        },
      });
      const app = express();
      app.use(express.json());
      app.use((_request, response, next) => {
        response.locals.identity = identity;
        next();
      });
      app.use(
        "/organizations/:organizationId/documents",
        createDocumentUploadRoutes({
          database,
          config,
          storage,
          producer,
        }),
      );
      app.use(errorHandler);
      const processing = createProcessingRepository({ database });
      const repository = createPolicyChunkRepository({ database });
      const chunker = createPolicyChunker({
        tokens: createTokenCounter(),
        settings: {
          target: config.chunkTargetTokens,
          maximum: config.chunkMaxTokens,
          overlap: config.chunkOverlapTokens,
        },
      });
      const wait = async () => {
        const deadline = Date.now() + 12000;
        while (Date.now() < deadline) {
          const counts = await observer.getJobCounts(
            "failed",
            "waiting",
            "active",
            "delayed",
            "prioritized",
            "waiting-children",
          );
          if (counts.failed) throw new Error("Synthetic job failed");
          if (Object.values(counts).every((count) => count === 0)) return;
          await delay(40);
        }
        throw new Error("Chunk worker deadline exceeded");
      };
      try {
        await worker.start();
        await withServer(app, async (base) => {
          const documents =
            base + `/organizations/${organization.id}/documents`;
          const upload = async (version: string) => {
            const bytes = Buffer.from(
              "%PDF-1.7 Synthetic policy " + version + " " + uuid(),
            );
            const sha256 = createHash("sha256").update(bytes).digest("hex");
            const response = await fetch(documents, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "Idempotency-Key": uuid(),
              },
              body: JSON.stringify({
                type: "policy",
                documentType: "policy",
                title: "Synthetic chunk policy",
                policyKey: "SME",
                policyVersion: version,
                productCode: "SME",
                fileName: "policy.pdf",
                mediaType: "application/pdf",
                byteSize: bytes.length,
                sha256,
              }),
            });
            assert.equal(response.status, 201);
            const document = await response.json();
            let key = "";
            await database.transaction(async (db) => {
              await db.query("SELECT set_config('app.tenant_id',$1,true)", [
                organization.id,
              ]);
              const result = await db.query(
                "SELECT object_key FROM underwriting.documents WHERE id=$1",
                [document.id],
              );
              key = result.rows[0]!.object_key;
            });
            metadata.set(key, {
              byteSize: bytes.length,
              contentType: "application/pdf",
              checksumSha256: Buffer.from(sha256, "hex").toString("base64"),
              metadata: {
                sha256,
                documentid: document.id,
                organizationid: organization.id,
              },
            });
            assert.equal(
              (
                await fetch(`${documents}/${document.id}/complete`, {
                  method: "POST",
                })
              ).status,
              200,
            );
            await wait();
            return document;
          };
          const first = await upload("1");
          assert.equal(starts, 1);
          assert.equal(gets, 1);
          assert.equal(normalizedReads, 2);
          const response = await fetch(`${documents}/${first.id}/chunks`);
          assert.equal(response.status, 200);
          const result = await response.json();
          assert.equal(result.run.status, "CHUNKED");
          assert.equal(result.chunks.length, 1);
          assert.equal(result.chunks[0].organizationId, organization.id);
          assert.ok(result.chunks[0].text.includes("SHALL NOT"));
          assert.equal(result.run.policyVersionId, first.id);
          const payload = await processing.getPayload({
            identity,
            organizationId: organization.id,
            documentId: first.id,
          });
          const job = await repository.prepare({
            payload,
            chunkingVersion: chunker.version,
          });
          assert.ok(job);
          const queueJob = await observer.getJob(policyChunkJobId(job));
          assert.ok(queueJob);
          await queueJob.retry("completed");
          await wait();
          assert.equal(starts, 1);
          assert.equal(gets, 1);
          assert.equal(normalizedReads, 2);
          const replay = await (
            await fetch(`${documents}/${first.id}/chunks`)
          ).json();
          assert.deepEqual(replay.chunks, result.chunks);
          await assert.rejects(
            repository.begin({
              payload: { ...job, tenantId: foreign.id },
              token: uuid(),
              attempt: 1,
            }),
            /parsed policy/,
          );
          await assert.rejects(
            repository.prepare({
              payload: { ...payload, tenantId: foreign.id },
              chunkingVersion: chunker.version,
            }),
            /parsed policy/,
          );
          await assert.rejects(
            repository.inspect({
              identity: { subject: "outsider" },
              organizationId: organization.id,
              id: first.id,
            }),
            /permission/,
          );
          const forbidden = await fetch(
            `${base}/organizations/${foreign.id}/documents/${first.id}/chunks`,
          );
          assert.equal(forbidden.status, 404);
          const second = await upload("2");
          const versionTwo = await (
            await fetch(`${documents}/${second.id}/chunks`)
          ).json();
          assert.equal(versionTwo.run.policyVersionId, second.id);
          assert.notEqual(versionTwo.run.id, result.run.id);
          assert.notEqual(versionTwo.chunks[0].id, result.chunks[0].id);
          const run = await repository.prepare({
            payload,
            chunkingVersion:
              chunker.version.slice(0, -1) +
              (chunker.version.endsWith("0") ? "1" : "0"),
          });
          assert.ok(run);
          const token = uuid();
          assert.ok(
            await repository.begin({ payload: run, token, attempt: 1 }),
          );
          await assert.rejects(
            repository.complete({
              payload: run,
              token: uuid(),
              attempt: 1,
              chunks: [],
              durationMs: 1,
              tokenizerVersion: "synthetic",
              pageCount: 1,
            }),
            /no longer current/,
          );
          await repository.fail({
            payload: run,
            token,
            attempt: 1,
            terminal: true,
            code: "SYNTHETIC_CLEANUP",
          });
          const mismatchedVersionPayload: ChunkJob = {
            ...job,
            policyVersionId: second.id,
          };
          await assert.rejects(
            repository.begin({
              payload: mismatchedVersionPayload,
              token: uuid(),
              attempt: 1,
            }),
            /parsed policy/,
          );
        });
      } finally {
        await worker.close();
        await producer.close();
        await observer.obliterate({ force: true });
        await observer.close();
        await database.close();
      }
    });
  },
);
