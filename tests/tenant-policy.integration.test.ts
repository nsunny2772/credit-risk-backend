import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import { v4 as uuid } from "uuid";

import { createDatabase } from "@connection/database";
import createApplicationRepository from "@repositories/application.repository";
import createTenantPolicyRepository from "@repositories/tenant-policy.repository";
import createTenantService from "@services/tenant.service";

const url = process.env.UNDERWRITING_TEST_DATABASE_URL;
const ownerUrl = process.env.UNDERWRITING_TEST_OWNER_DATABASE_URL;
(url && ownerUrl ? describe : describe.skip)(
  "real pgvector retrieval with explicit embedding fixtures",
  function () {
    this.timeout(20000);
    it("filters tenant, product, approval, effective date, model revision and exact version before vector ranking", async () => {
      const address = new URL(url!);
      assert.ok(
        ["localhost", "127.0.0.1"].includes(address.hostname) &&
          address.pathname.startsWith("/underwriting_test_"),
      );
      const database = createDatabase(url!);
      const owner = createDatabase(ownerUrl!);
      try {
        const user = { subject: "policy-test-" + uuid() };
        const foreign = { subject: "foreign-" + uuid() };
        const apps = createApplicationRepository(database);
        const a = await apps.createOrganization({
          identity: user,
          name: "Policy Bank A",
        });
        const b = await apps.createOrganization({
          identity: foreign,
          name: "Policy Bank B",
        });
        const vector = Array.from({ length: 1024 }, (_, index) =>
          index === 0 ? 1 : 0,
        );
        const revision = "a".repeat(40);
        const ids: string[] = [];
        for (const kind of [
          "valid",
          "other-valid",
          "draft",
          "expired",
          "other-product",
          "foreign",
          "other-revision",
        ]) {
          const organizationId = kind === "foreign" ? b.id : a.id;
          const identity = kind === "foreign" ? foreign : user;
          const id = uuid();
          if (kind === "valid" || kind === "other-valid") ids.push(id);
          await createTenantService(owner).authorized({
            identity: identity,
            organizationId: organizationId,
            allowed: ["owner"],
            run: async (db) => {
              await db.query(
                `INSERT INTO underwriting.policy_versions (organization_id,id,policy_key,version,product_code,title,original_object_key,original_sha256,status,effective_from,effective_to,approved_by,approved_at,created_by) VALUES ($1,$2,$8,'test-v1',$3,'Synthetic fixture','synthetic-original',$4,$5,'2026-01-01',$6,$7,now(),$7)`,
                [
                  organizationId,
                  id,
                  kind === "other-product" ? "HOME" : "SME",
                  "0".repeat(64),
                  kind === "draft" ? "draft" : "approved",
                  kind === "expired" ? "2026-01-31" : null,
                  identity.subject,
                  id,
                ],
              );
              const content = "Synthetic eligibility reference " + kind;
              const hash = createHash("sha256").update(content).digest("hex");
              await db.query(
                `INSERT INTO underwriting.policy_chunks (organization_id,id,policy_version_id,page_number,clause_ref,content,content_sha256,embedding,embedding_model,embedding_revision) VALUES ($1,$2,$3,1,'Clause 1',$4,$5,$6::vector,'BAAI/bge-m3',$7)`,
                [
                  organizationId,
                  uuid(),
                  id,
                  content,
                  hash,
                  JSON.stringify(vector),
                  kind === "other-revision" ? "b".repeat(40) : revision,
                ],
              );
            },
          });
        }
        let calls = 0;
        const policies = createTenantPolicyRepository(database, {
          revision,
          embed: async () => {
            calls++;
            return [vector];
          },
        });
        const rows = await policies.search(
          user,
          a.id,
          "eligibility",
          "SME",
          "2026-12-08",
        );
        assert.deepEqual(
          rows.map((row) => row.policyVersionId).sort(),
          ids.sort(),
        );
        assert.ok(
          rows.every(
            (row) =>
              Number(row.distance) === 0 &&
              row.pageNumber === 1 &&
              row.version === "test-v1",
          ),
        );
        assert.equal(
          (
            await policies.search(
              user,
              a.id,
              "eligibility",
              "SME",
              "2026-12-08",
              ids[0],
            )
          ).length,
          1,
        );
        const before = calls;
        await assert.rejects(
          policies.search(user, b.id, "eligibility", "SME", "2026-12-08"),
          /permission/,
        );
        assert.equal(
          calls,
          before,
          "Unauthorized tenant must not trigger embeddings",
        );
        assert.equal(
          (await database.query("SELECT id FROM underwriting.policy_chunks"))
            .rows.length,
          0,
          "RLS must deny unscoped vector rows",
        );
      } finally {
        await owner.close();
        await database.close();
      }
    });
  },
);
