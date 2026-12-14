import { Router } from "express";
import type { Request, Response } from "express";

import type { WorkerHealthInput } from "@src/types/job.types";

export const createWorkerHealthRoutes = ({ worker }: WorkerHealthInput) => {
  const router = Router();
  const live = (_request: Request, response: Response) =>
    response.json({ status: "ok", service: "worker-service" });
  const ready = async (_request: Request, response: Response) => {
    const available = await worker.ready();
    response.status(available ? 200 : 503).json({
      status: available ? "ok" : "unavailable",
      service: "worker-service",
    });
  };
  router.get("/live", live);
  router.get("/ready", ready);
  return router;
};
