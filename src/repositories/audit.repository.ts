import { v4 as uuid } from "uuid";

import { AuditEntity } from "@src/entities/audit.entity";
import type { AuditInput } from "@src/types/repository.types";
import { requestContext } from "@utils/request-context";
import { requireEntityManager } from "@utils/entity-manager";

export const recordAuditEvent = async ({
  db,
  actor,
  action,
  resourceId,
  details = {},
}: AuditInput) => {
  await requireEntityManager(db)
    .getRepository(AuditEntity)
    .insert({
      organizationId: actor.organizationId,
      id: uuid(),
      actorSubject: actor.subject,
      action,
      resourceId,
      details: {
        ...details,
        ...(requestContext.getStore()
          ? { requestId: requestContext.getStore()?.requestId }
          : {}),
      },
    });
};
