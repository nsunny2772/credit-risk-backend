import type { RequestHandler } from "express";

import {
  LOCAL_OPERATOR,
  LOCAL_WORKSPACE_NAME,
  LOCAL_WORKSPACE_ERROR,
} from "@constants/local-workspace.constants";
import type { LocalWorkspaceDependencies } from "@src/types/local-workspace.types";
import { AppError } from "@utils/app-error";

const createLocalWorkspaceService = ({
  repository,
}: LocalWorkspaceDependencies) => {
  const identity = { subject: LOCAL_OPERATOR };
  let pending: Promise<string> | undefined;
  const resolveWorkspace = async () => {
    const rows = await repository.organizations(identity);
    const existing = rows.find((row) => row.name === LOCAL_WORKSPACE_NAME);
    if (existing) return existing.id;
    const created = await repository.createOrganization({
      identity,
      name: LOCAL_WORKSPACE_NAME,
    });
    return created.id;
  };
  const workspace = () => {
    pending ??= resolveWorkspace().catch((error) => {
      pending = undefined;
      throw error;
    });
    return pending;
  };
  const guard: RequestHandler = (_request, response, next) => {
    response.locals.identity = identity;
    next();
  };
  const describe: RequestHandler = async (_request, response) => {
    const workspaceId = await workspace();
    response.set("Cache-Control", "no-store").json({
      workspaceId,
      authentication: "local_operator",
      operatorVerified: false,
    });
  };
  const restrictWorkspace: RequestHandler = async (
    request,
    _response,
    next,
  ) => {
    const id = await workspace();
    if (String(request.params.organizationId) !== id) {
      const { code, message } = LOCAL_WORKSPACE_ERROR;
      return next(new AppError(403, code, message));
    }
    next();
  };
  return { guard, describe, restrictWorkspace };
};
export default createLocalWorkspaceService;
