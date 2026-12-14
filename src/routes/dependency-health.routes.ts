import { Router } from "express";

import type { OperationsDependencies } from "@src/types/operations.types";

export const createDependencyHealthRoutes = ({
  database,
  producer,
}: OperationsDependencies) => {
  const router = Router();
  router.get("/", async (_request, response) => {
    let connected: boolean;
    try {
      connected = database.configured && (await database.check()) !== false;
    } catch {
      connected = false;
    }
    const queue = producer?.ready
      ? await producer.ready().catch(() => false)
      : false;
    const ready = connected && queue;
    response
      .status(ready ? 200 : 503)
      .set("Cache-Control", "no-store")
      .json({
        status: ready ? "ok" : "unavailable",
        database: connected ? "connected" : "unavailable",
        queue: queue ? "connected" : "unavailable",
      });
  });
  return router;
};
