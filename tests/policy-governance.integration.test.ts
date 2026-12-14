import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import { v4 as uuid } from "uuid";

import { loadConfig } from "@config";
import { createDataSource } from "@connection/data-source";
import createApplications from "@repositories/application.repository";
import createDocuments from "@repositories/document.repository";
import createGovernance from "@repositories/policyGovernance.repository";
import createRetrieval from "@repositories/policyRetrieval.repository";
import createChunks from "@repositories/policyChunk.repository";
import createEmbeddingRepository from "@repositories/policyEmbedding.repository";
import createMetadata from "@services/documentService/policyMetadata.service";
import createChunkProcessor from "@services/documentService/policyChunkProcessing.service";
import { documentSchema, DocumentType } from "@models/document.model";
import { PolicyExtractionEntity } from "@src/entities/policyExtraction.entity";
import { PolicyVersionEntity } from "@src/entities/policyVersion.entity";
import { PolicyRuleSetEntity } from "@src/entities/policyRuleSet.entity";
import { ProcessingEntity } from "@src/entities/processing.entity";
import { PolicyDocumentChunkEntity } from "@src/entities/policyDocumentChunk.entity";
import { policyChunkJobId } from "@src/jobs/policyChunk.job";
import { createLogger } from "@utils/logger";
import { LogLevel } from "@src/types/logger.types";
import { EmbeddingInputType } from "@constants/policy-embedding.constants";
import type { AppDatabase } from "@repositories/borrower.repository";
import type { DatabaseSession } from "@src/types/database.types";
import type { JobProducer } from "@src/types/job.types";
import type { ChunkJob } from "@src/types/chunking.types";
import { ProcessingStatus } from "@constants/job.constants";
import type { ObjectStorageService } from "@src/types/storage.types";
import { sampleDocument, sampleElement } from "@tests/policy-chunking.samples";

const url =
  process.env.POLICY_GOVERNANCE_TEST_DATABASE_URL ??
  process.env.UNDERWRITING_TEST_DATABASE_URL;
(url ? describe : describe.skip)(
  "policy governance with rollback-only local PostgreSQL",
  function () {
    this.timeout(30000);
    it("persists audited/idempotent approval, correction and rejection; scopes historical RAG; leaves rules inactive", async () => {
      const address = new URL(url!);
      assert.ok(["127.0.0.1", "localhost"].includes(address.hostname));
      const source = createDataSource({ connectionString: url! });
      await source.initialize();
      const runner = source.createQueryRunner();
      await runner.connect();
      await runner.startTransaction();
      const query: DatabaseSession["query"] = async (text, params) => {
        const result = await runner.query(text, params, true);
        return { rows: result.records, rowCount: result.affected ?? null };
      };
      const database: AppDatabase = {
        configured: true,
        check: async () => true,
        query,
        transaction: async (run) => {
          await runner.startTransaction();
          try {
            const result = await run({
              configured: true,
              check: async () => true,
              query,
              manager: runner.manager,
            });
            await runner.commitTransaction();
            return result;
          } catch (error) {
            await runner.rollbackTransaction();
            throw error;
          }
        },
      };
      try {
        const identity = { subject: "local-workbench-operator" };
        const org = await createApplications(database).createOrganization({
          identity,
          name: `Synthetic policy governance ${uuid()}`,
        });
        const organizationId = org.id;
        const artifacts = new Map<string, Buffer>();
        const queued = new Map<string, ChunkJob>();
        const producer = {
          enqueuePolicyDocument: async () => {},
          enqueuePolicyChunks: async (payload: ChunkJob) => {
            queued.set(payload.documentId, payload);
          },
          close: async () => {},
        } as JobProducer;
        const unexpected = async (): Promise<never> => {
          throw new Error(
            "Unexpected storage operation in synthetic verification",
          );
        };
        const storage: ObjectStorageService = {
          createPresignedUploadUrl: unexpected,
          createPresignedDownloadUrl: unexpected,
          getObjectMetadata: unexpected,
          objectExists: unexpected,
          writeObject: unexpected,
          deleteObject: unexpected,
          configured: true,
          namespace: "explicit-test-storage",
          readObject: async ({ key }: { key: string }) => {
            const bytes = artifacts.get(key);
            assert.ok(bytes);
            return bytes;
          },
        };
        const config = {
          ...loadConfig({}),
          localWorkspaceEnabled: false,
          metadataLlmEnabled: false,
        };
        const metadata = createMetadata({
          config,
          database,
          storage,
          producer,
          provider: {
            configured: false,
            model: "explicit-test-double",
            extract: async () => {
              throw new Error("Unexpected model call");
            },
          },
        });
        const documents = createDocuments(database);
        const governance = createGovernance({
          database,
          allowSelfPolicyApproval: true,
        });
        const profile = {
          id: "synthetic-embedding-v1",
          provider: "fixture",
          model: "explicit-test-double",
          modelVersion: "1",
          dimensions: 2,
        };
        const embeddings = createEmbeddingRepository({ database });
        const seed = async ({
          reference,
          version,
          date,
          products = "SME_TERM",
        }: {
          reference: string;
          version: string;
          date: string;
          products?: string;
        }) => {
          const file = Buffer.from(`synthetic-${uuid()}`),
            sha = createHash("sha256").update(file).digest("hex");
          const input = documentSchema.parse({
            type: "policy",
            documentType: "policy",
            fileName: "synthetic.pdf",
            mediaType: "application/pdf",
            byteSize: file.length,
            sha256: sha,
          });
          const doc = await documents.reserve({
            identity,
            organizationId,
            input,
            key: uuid(),
            namespace: storage.namespace,
          });
          await assert.rejects(
            documents.reserve({
              identity,
              organizationId,
              input,
              key: uuid(),
              namespace: storage.namespace,
            }),
            /already|duplicate/i,
          );
          await documents.complete({ identity, organizationId, id: doc.id });
          const normalized = {
            ...sampleDocument(
              [
                `Policy title: Synthetic Policy ${reference}`,
                `Policy Reference: ${reference}`,
                `Version: ${version}`,
                `Applicable Loan Products: ${products}`,
                `Effective Date: ${date}`,
              ].map((text) => sampleElement(text)),
            ),
            documentId: doc.id,
            sourceSha256: sha,
            pipelineVersion: "synthetic-textract-v1",
          };
          const bytes = Buffer.from(JSON.stringify(normalized)),
            key = `synthetic/${doc.id}.json`;
          artifacts.set(key, bytes);
          await query(
            "SELECT set_config('app.user_id',$1,true),set_config('app.tenant_id',$2,true)",
            [identity.subject, organizationId],
          );
          await runner.manager.getRepository(PolicyExtractionEntity).insert({
            organizationId,
            id: uuid(),
            documentId: doc.id,
            policyVersionId: doc.id,
            pipelineVersion: normalized.pipelineVersion,
            parserVersion: "fixture",
            sourceSha256: sha,
            storageNamespace: storage.namespace,
            clientRequestToken: createHash("sha256")
              .update(doc.id)
              .digest("hex"),
            textractStatus: "SUCCEEDED",
            normalizedKey: key,
            normalizedSha256: createHash("sha256").update(bytes).digest("hex"),
            normalizedBytes: bytes.length,
            quality: {
              status: ProcessingStatus.PARSED,
              warnings: [],
              metrics: {
                pageCount: 1,
                elementCount: 5,
                tableCount: 0,
                warningCount: 0,
                durationMs: 1,
              },
            },
          });
          const processing = await runner.manager
            .getRepository(ProcessingEntity)
            .findOneByOrFail({ organizationId, documentId: doc.id });
          await metadata.process({
            tenantId: organizationId,
            documentId: doc.id,
            policyId: processing.policyId,
            policyVersionId: doc.id,
            metadataVersion: "policy-metadata-v1",
          });
          const chunkPayload = queued.get(doc.id);
          assert.ok(chunkPayload);
          await createChunkProcessor({
            config,
            repository: createChunks({ database }),
            storage,
            logger: createLogger(LogLevel.SILENT),
          }).process({
            payload: chunkPayload,
            jobId: policyChunkJobId(chunkPayload),
            attempt: 1,
            maxAttempts: 1,
          });
          const payload = await embeddings.prepare({
            identity,
            organizationId,
            id: doc.id,
            chunkRunId: chunkPayload.runId,
            profile,
          });
          const token = uuid();
          await embeddings.begin({ payload, token });
          const chunks = await embeddings.pending({
            payload,
            token,
            limit: 32,
          });
          await embeddings.persist({
            payload,
            token,
            chunks,
            vectors: chunks.map(() => [1, 0]),
          });
          assert.equal(await embeddings.finish({ payload, token }), true);
          return doc;
        };
        const reference = `REF-${uuid()}`;
        const first = await seed({
          reference,
          version: "1",
          date: "2027-01-01",
          products: "SME_TERM, WORKING_CAPITAL",
        });
        const ctx = { identity, organizationId, policyVersionId: first.id };
        const approval = {
          ...ctx,
          action: "approve" as const,
          effectiveFrom: "2027-01-01",
          reason: "Reviewed synthetic source evidence",
          requestKey: uuid(),
        };
        await assert.rejects(
          createGovernance({ database }).transition(approval),
        );
        await assert.rejects(
          governance.transition({
            ...approval,
            identity: { subject: "outsider" },
          }),
        );
        await assert.rejects(
          governance.transition({ ...approval, expectedMetadataRevision: 999 }),
          /metadata changed/i,
        );
        assert.equal(
          (await governance.transition(approval)).status,
          "approved",
        );
        assert.equal(
          (await governance.transition(approval)).status,
          "approved",
        );
        await assert.rejects(
          governance.transition({
            ...approval,
            reason: "Changed request payload should conflict",
          }),
        );
        const contender = source.createQueryRunner();
        await contender.connect();
        await contender.startTransaction();
        try {
          const lock = await contender.query(
            "SELECT pg_try_advisory_xact_lock(hashtextextended($1,0)) AS acquired",
            [`${organizationId}:policy:${reference}`],
          );
          assert.equal(
            lock[0].acquired,
            false,
            "Concurrent policy-family approval must wait for the in-flight transaction",
          );
        } finally {
          await contender.rollbackTransaction();
          await contender.release();
        }
        const details = await governance.details(ctx);
        assert.equal(
          details.history.filter((event) => event.action === "policy.approve")
            .length,
          1,
        );
        assert.equal(details.policy.status, "approved");
        assert.equal(
          (
            await documents.list({
              identity,
              organizationId,
              type: DocumentType.POLICY,
            })
          ).documents.find((doc) => doc.id === first.id)?.policyStatus,
          "approved",
        );
        await query(
          "SELECT set_config('app.user_id',$1,true),set_config('app.tenant_id',$2,true)",
          [identity.subject, organizationId],
        );
        assert.equal(
          await runner.manager
            .getRepository(PolicyRuleSetEntity)
            .countBy({ organizationId }),
          0,
        );
        const second = await seed({
          reference,
          version: "2",
          date: "2027-02-01",
        });
        const secondCtx = {
          identity,
          organizationId,
          policyVersionId: second.id,
        };
        await assert.rejects(
          governance.transition({
            ...secondCtx,
            action: "approve",
            effectiveFrom: "2027-01-01",
            reason: "Conflicting same-policy effective date",
          }),
        );
        assert.equal(
          (
            await governance.transition({
              ...secondCtx,
              action: "approve",
              effectiveFrom: "2027-02-01",
              reason: "Reviewed replacement policy version",
            })
          ).supersedesVersionId,
          first.id,
        );
        const retrieval = createRetrieval({
          database,
          provider: {
            profile,
            configured: true,
            embed: async ({ inputType }) => {
              assert.equal(inputType, EmbeddingInputType.QUERY);
              return [[1, 0]];
            },
          },
        });
        const historical = await retrieval.search({
          identity,
          organizationId,
          productCode: "SME_TERM",
          assessmentDate: "2027-01-15",
          query: "Policy reference",
        });
        assert.ok(historical.passages.length);
        assert.ok(
          historical.passages.every(
            (passage) => passage.policyVersionId === first.id,
          ),
        );
        const replacement = await retrieval.search({
          identity,
          organizationId,
          productCode: "SME_TERM",
          assessmentDate: "2027-02-01",
          query: "Policy reference",
        });
        assert.ok(replacement.passages.length);
        assert.ok(
          replacement.passages.every(
            (passage) => passage.policyVersionId === second.id,
          ),
        );
        const remainingScope = await retrieval.search({
          identity,
          organizationId,
          productCode: "WORKING_CAPITAL",
          assessmentDate: "2027-02-01",
          query: "Policy reference",
        });
        assert.ok(remainingScope.passages.length);
        assert.ok(
          remainingScope.passages.every(
            (passage) => passage.policyVersionId === first.id,
          ),
        );
        assert.deepEqual(
          (
            await retrieval.search({
              identity,
              organizationId,
              productCode: "UNKNOWN",
              assessmentDate: "2027-02-01",
              query: "Policy reference",
            })
          ).passages,
          [],
        );
        const third = await seed({
          reference: `CORRECTION-${uuid()}`,
          version: "1",
          date: "2027-01-01",
        });
        const thirdCtx = {
          identity,
          organizationId,
          policyVersionId: third.id,
        };
        await governance.transition({
          ...thirdCtx,
          action: "request_correction",
          reason: "Please correct the policy title",
        });
        await assert.rejects(
          governance.transition({
            ...thirdCtx,
            action: "approve",
            effectiveFrom: "2027-01-01",
            reason: "Approval before requested correction",
          }),
        );
        const before = (
          await metadata.inspect({ identity, organizationId, id: third.id })
        ).metadata;
        assert.ok(before);
        await metadata.review({
          identity,
          organizationId,
          id: third.id,
          revision: before.revision,
          corrections: { title: "Corrected synthetic source title" },
          confirmExtraction: true,
          reason: "Corrected title after source review",
        });
        const after = (
          await metadata.inspect({ identity, organizationId, id: third.id })
        ).metadata;
        assert.deepEqual(after?.extracted, before.extracted);
        assert.equal(
          (await governance.details(thirdCtx)).policy.status,
          "draft",
        );
        assert.ok(
          (await governance.details(thirdCtx)).history.some(
            (event) => event.action === "policy_metadata.corrected",
          ),
        );
        await governance.transition({
          ...thirdCtx,
          action: "reject",
          reason: "Source does not meet review requirements",
        });
        await assert.rejects(
          governance.transition({
            ...thirdCtx,
            action: "approve",
            effectiveFrom: "2027-01-01",
            reason: "Cannot approve rejected source",
          }),
        );
        assert.equal(
          (await governance.details(thirdCtx)).policy.status,
          "rejected",
        );
        assert.equal(
          (await runner.manager
            .getRepository(PolicyDocumentChunkEntity)
            .countBy({ organizationId })) > 0,
          true,
        );
        assert.equal(
          await runner.manager
            .getRepository(PolicyVersionEntity)
            .countBy({ organizationId }),
          3,
        );
      } finally {
        await runner.rollbackTransaction();
        await runner.release();
        await source.destroy();
      }
    });
  },
);
