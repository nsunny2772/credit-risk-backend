import { QueueEvents } from "bullmq";
import type { Response } from "express";
import { z } from "zod";

import {
  DOCUMENT_PROGRESS_STAGES,
  DocumentOverallStatus,
  DocumentProgressStage,
  DocumentStageStatus,
  SSE_HEARTBEAT_INTERVAL_MS,
  SSE_RETRY_INTERVAL_MS,
} from "@constants/document-progress.constants";
import type {
  DocumentEventsDependencies,
  DocumentEventsService,
  DocumentProgressNotice,
  DocumentProgressSnapshot,
  DocumentStream,
  DocumentStreamInput,
} from "@src/types/document-progress.types";
import { documentProgressEventName } from "@utils/document-progress";
import { createRedisConnection } from "@utils/redis-connection";

const stageSchema = z.object({
  stage: z.nativeEnum(DocumentProgressStage),
  status: z.nativeEnum(DocumentStageStatus),
  errorCode: z.string().nullable(),
  startedAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  updatedAt: z.string(),
});
const failureSchema = z.object({
  stage: z.nativeEnum(DocumentProgressStage),
  code: z.string(),
  message: z.string(),
  at: z.string(),
});
const noticeSchema = z.object({
  organizationId: z.string().uuid(),
  event: z.object({
    documentId: z.string().uuid(),
    overallStatus: z.nativeEnum(DocumentOverallStatus),
    currentStage: z.nativeEnum(DocumentProgressStage),
    stage: z.nativeEnum(DocumentProgressStage),
    status: z.nativeEnum(DocumentStageStatus),
    stages: z.array(stageSchema).length(DOCUMENT_PROGRESS_STAGES.length),
    startedAt: z.string(),
    completedAt: z.string().nullable(),
    updatedAt: z.string(),
    message: z.string(),
    failure: failureSchema.nullable(),
    metadataStatus: z.string().nullable(),
    reviewRequired: z.boolean(),
  }),
});

interface StreamClient {
  response: Response;
  heartbeat: NodeJS.Timeout;
  closed: boolean;
}
const streamKey = (organizationId: string, documentId: string) =>
  `${organizationId}:${documentId}`;

const createDocumentEventsService = ({
  config,
  logger,
}: DocumentEventsDependencies): DocumentEventsService => {
  const clients = new Map<string, Set<StreamClient>>();
  let queueEvents: QueueEvents | undefined;
  const write = (response: Response, event: DocumentProgressSnapshot) => {
    const name = documentProgressEventName(event.overallStatus);
    response.write(`event: ${name}\ndata: ${JSON.stringify(event)}\n\n`);
    const flush = (response as Response & { flush?: () => void }).flush;
    flush?.call(response);
  };
  const publish = (notice: DocumentProgressNotice) => {
    const group = clients.get(
      streamKey(notice.organizationId, notice.event.documentId),
    );
    if (!group) return;
    for (const client of [...group]) {
      if (client.closed) continue;
      try {
        write(client.response, notice.event);
      } catch {
        client.closed = true;
        clearInterval(client.heartbeat);
        group.delete(client);
        if (!group.size)
          clients.delete(
            streamKey(notice.organizationId, notice.event.documentId),
          );
      }
    }
  };
  if (config.redisUrl) {
    queueEvents = new QueueEvents(config.policyQueueName, {
      prefix: config.jobQueuePrefix,
      connection: createRedisConnection({
        url: config.redisUrl,
        worker: true,
      }),
    });
    queueEvents.on("error", () =>
      logger.warn("document_events", {
        operation: "connection",
        status: "unavailable",
      }),
    );
    queueEvents.on("progress", ({ jobId, data }) => {
      const notice = noticeSchema.safeParse(data);
      if (!notice.success) {
        logger.warn("document_events", {
          jobId,
          operation: "progress",
          status: "invalid",
        });
        return;
      }
      publish(notice.data);
    });
  }
  const subscribe = ({
    organizationId,
    documentId,
    response,
    initial,
  }: DocumentStreamInput): DocumentStream => {
    const key = streamKey(organizationId, documentId);
    const heartbeat = setInterval(() => {
      if (response.writableEnded) return;
      try {
        response.write(": heartbeat\n\n");
      } catch {
        /* the request close handler removes the client */
      }
    }, SSE_HEARTBEAT_INTERVAL_MS);
    heartbeat.unref();
    const client: StreamClient = { response, heartbeat, closed: false };
    const group = clients.get(key) ?? new Set<StreamClient>();
    group.add(client);
    clients.set(key, group);
    response.write(`retry: ${SSE_RETRY_INTERVAL_MS}\n\n`);
    const close = () => {
      if (client.closed) return;
      client.closed = true;
      clearInterval(heartbeat);
      group.delete(client);
      if (!group.size) clients.delete(key);
      if (!response.writableEnded) response.end();
    };
    response.once("close", close);
    write(response, initial);
    return { close };
  };
  const close = async () => {
    for (const group of clients.values()) {
      for (const client of group) {
        client.closed = true;
        clearInterval(client.heartbeat);
        if (!client.response.writableEnded) client.response.end();
      }
    }
    clients.clear();
    await queueEvents?.close();
  };
  return { enabled: Boolean(queueEvents), publish, subscribe, close };
};
export default createDocumentEventsService;
