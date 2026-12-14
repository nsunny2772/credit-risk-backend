import assert from "node:assert/strict";

import { v4 as uuid } from "uuid";

import { createDatabase } from "@connection/database";
import createApplicationRepository from "@repositories/application.repository";

const url = process.env.UNDERWRITING_TEST_DATABASE_URL;
(url ? describe : describe.skip)(
  "real tenant-isolated PostgreSQL applications",
  function () {
    this.timeout(20000);
    it("isolates organizations, enforces roles, replays creation and resets pooled transaction context", async () => {
      const target = new URL(url!);
      assert.ok(
        ["localhost", "127.0.0.1"].includes(target.hostname) &&
          target.pathname.startsWith("/underwriting_test_"),
      );
      const database = createDatabase(url!);
      const repository = createApplicationRepository(database);
      const alice = { subject: "alice-" + uuid() };
      const bob = { subject: "bob-" + uuid() };
      try {
        const a = await repository.createOrganization({
          identity: alice,
          name: "Bank A",
        });
        const b = await repository.createOrganization({
          identity: bob,
          name: "Bank B",
        });
        assert.deepEqual(
          (await repository.organizations(alice)).map((row) => row.id),
          [a.id],
        );
        assert.deepEqual(
          (await repository.organizations(bob)).map((row) => row.id),
          [b.id],
        );
        const input = {
          borrowerName: "Synthetic Trading Ltd",
          borrowerType: "company" as const,
          productCode: "SME_TERM",
          requestedAmountPaise: "10000000",
          termMonths: 24,
          purpose: "Working capital",
          currency: "INR" as const,
        };
        const key = uuid();
        const row = await repository.create({
          identity: alice,
          organizationId: a.id,
          input: input,
          requestKey: key,
        });
        assert.equal(
          (
            await repository.create({
              identity: alice,
              organizationId: a.id,
              input: input,
              requestKey: key,
            })
          ).id,
          row.id,
        );
        await assert.rejects(
          repository.create({
            identity: alice,
            organizationId: a.id,
            input: { ...input, termMonths: 12 },
            requestKey: key,
          }),
          /already used/,
        );
        assert.equal(
          (
            await repository.find({
              identity: alice,
              organizationId: a.id,
              id: row.id,
            })
          ).requestedAmountPaise,
          "10000000",
        );
        await assert.rejects(
          repository.list({
            identity: alice,
            organizationId: b.id,
          }),
          /permission/,
        );
        await assert.rejects(
          repository.find({
            identity: bob,
            organizationId: b.id,
            id: row.id,
          }),
          /not found/,
        );
        await database
          .transaction(async (db) => {
            await db.query(
              "SELECT set_config('app.user_id',$1,true),set_config('app.tenant_id',$2,true)",
              [bob.subject, b.id],
            );
            assert.equal(
              (
                await db.query(
                  "SELECT id FROM underwriting.applications WHERE id=$1",
                  [row.id],
                )
              ).rows.length,
              0,
            );
            await db.query("SAVEPOINT denied_write");
            await assert.rejects(
              db.query(
                "INSERT INTO underwriting.applications (organization_id,id,borrower_name,borrower_type,product_code,requested_amount_paise,term_months,purpose,currency,created_by,request_key,request_hash) VALUES ($1,$2,'Spoof','company','SME',100,12,'test','INR',$3,$4,'test')",
                [a.id, uuid(), bob.subject, uuid()],
              ),
              /row-level security/,
            );
            await db.query("ROLLBACK TO SAVEPOINT denied_write");
          })
          .catch((error) => {
            if (!String(error).includes("current transaction is aborted"))
              throw error;
          });
        assert.equal(
          (await database.query("SELECT id FROM underwriting.applications"))
            .rows.length,
          0,
          "No tenant setting should leak into a pooled connection",
        );
        const events = await database.transaction(async (db) => {
          await db.query(
            "SELECT set_config('app.user_id',$1,true),set_config('app.tenant_id',$2,true)",
            [alice.subject, a.id],
          );
          return db.query(
            "SELECT action FROM underwriting.audit_events WHERE resource_id=$1",
            [row.id],
          );
        });
        assert.equal(
          events.rows.length,
          1,
          "Idempotent replay must not duplicate the audit event",
        );
      } finally {
        await database.close();
      }
    });
  },
);
