import assert from "node:assert/strict";

import express from "express";

import createLocalWorkspaceService from "@services/localWorkspace.service";
import {
  LOCAL_OPERATOR,
  LOCAL_WORKSPACE_NAME,
} from "@constants/local-workspace.constants";
import { errorHandler } from "@middlewares/error-handler";
import { withServer } from "@tests/http-test-server";

const workspaceId = "4c7bc592-bab3-47c9-bf11-e606b2ca2c81";

describe("single-workspace access", () => {
  it("resolves one workspace without login and ignores caller-supplied identity", async () => {
    let creations = 0;
    const service = createLocalWorkspaceService({
      repository: {
        organizations: async (identity) => {
          assert.equal(identity.subject, LOCAL_OPERATOR);
          return [];
        },
        createOrganization: async ({ identity, name }) => {
          assert.equal(identity.subject, LOCAL_OPERATOR);
          assert.equal(name, LOCAL_WORKSPACE_NAME);
          creations += 1;
          return { id: workspaceId, name, role: "owner" };
        },
      },
    });
    const app = express();
    app.use(service.guard);
    app.get("/workspace", service.describe);
    app.use("/organizations/:organizationId", service.restrictWorkspace);
    app.get(
      "/organizations/:organizationId/applications",
      (_request, response) => {
        response.json({
          applications: [],
          operator: response.locals.identity.subject,
        });
      },
    );
    app.use(errorHandler);
    await withServer(app, async (base) => {
      for (const headers of [
        new Headers(),
        new Headers({ Authorization: "Bearer forged", "X-User-Id": "other" }),
      ]) {
        const response = await fetch(`${base}/workspace`, { headers });
        assert.equal(response.status, 200);
        assert.equal(response.headers.get("cache-control"), "no-store");
        assert.deepEqual(await response.json(), {
          workspaceId,
          authentication: "local_operator",
          operatorVerified: false,
        });
      }
      const response = await fetch(
        `${base}/organizations/${workspaceId}/applications`,
      );
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), {
        applications: [],
        operator: LOCAL_OPERATOR,
      });
      const denied = await fetch(
        `${base}/organizations/00000000-0000-4000-8000-000000000001/applications`,
      );
      assert.equal(denied.status, 403);
      assert.equal((await denied.json()).error.code, "WORKSPACE_MISMATCH");
      assert.equal(creations, 1);
    });
  });
});
