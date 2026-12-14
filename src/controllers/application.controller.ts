import type { Request, Response } from "express";
import { z } from "zod";

import {
  applicationSchema,
  underwritingAgents,
  type Identity,
} from "@models/underwriting.model";
import type { ApplicationRepository } from "@src/types/repository.types";
import { ApplicationStatus } from "@constants/application.constants";
import { AppError } from "@utils/app-error";

const createApplicationController = (repository: ApplicationRepository) => {
  const identity = (response: Response) => response.locals.identity as Identity;
  const organizationId = (request: Request) =>
    z.string().uuid().parse(request.params.organizationId);
  const organizations = async (_request: Request, response: Response) => {
    const entries = await repository.organizations(identity(response));
    response.json({ organizations: entries });
  };
  const createOrganization = async (request: Request, response: Response) => {
    const input = z
      .object({ name: z.string().trim().min(1).max(200) })
      .strict()
      .safeParse(request.body);
    if (!input.success)
      throw new AppError(
        400,
        "INVALID_ORGANIZATION",
        "Provide an organization name",
      );
    const organization = await repository.createOrganization({
      identity: identity(response),
      name: input.data.name,
    });
    response.status(201).json(organization);
  };
  const list = async (request: Request, response: Response) => {
    const cursor = z
      .object({ after: z.string().uuid().optional() })
      .strict()
      .safeParse(request.query);
    if (!cursor.success)
      throw new AppError(
        400,
        "INVALID_CURSOR",
        "Use a valid application cursor",
      );
    const result = await repository.list({
      identity: identity(response),
      organizationId: organizationId(request),
      after: cursor.data.after,
    });
    response.json(result);
  };
  const create = async (request: Request, response: Response) => {
    const input = applicationSchema.safeParse(request.body);
    const key = z.string().uuid().safeParse(request.header("Idempotency-Key"));
    if (!input.success || !key.success)
      throw new AppError(
        400,
        "INVALID_APPLICATION",
        "Provide valid loan details and a UUID Idempotency-Key",
      );
    const application = await repository.create({
      identity: identity(response),
      organizationId: organizationId(request),
      input: input.data,
      requestKey: key.data,
    });
    response.status(201).json(application);
  };
  const find = async (request: Request, response: Response) => {
    const id = z.string().uuid().parse(request.params.applicationId);
    const application = await repository.find({
      identity: identity(response),
      organizationId: organizationId(request),
      id,
    });
    response.json({
      application,
      score: {
        status: "not_configured",
        value: null,
        reason: "No approved organization scoring methodology",
      },
      eligibility: { status: "not_evaluated", recommendation: null },
      agents: underwritingAgents.map((agent) => ({
        ...agent,
        status: "not_configured",
      })),
      limitations: [
        "Financial documents and verified metrics are required before assessment",
        "Four-agent underwriting execution is not configured yet",
        "Final lending decisions require authorized human review",
      ],
    });
  };
  const transition = async (request: Request, response: Response) => {
    const input = z
      .object({
        status: z.enum([
          ApplicationStatus.DRAFT,
          ApplicationStatus.AWAITING_EVIDENCE,
          ApplicationStatus.READY_FOR_REVIEW,
        ]),
        expectedRevision: z.number().int().positive(),
        reason: z.string().trim().min(10).max(1000),
      })
      .strict()
      .safeParse(request.body);
    if (!input.success)
      throw new AppError(
        400,
        "INVALID_APPLICATION_TRANSITION",
        "Provide a status, expected revision and reason",
      );
    const application = await repository.transition({
      ...input.data,
      identity: identity(response),
      organizationId: organizationId(request),
      id: z.uuid().parse(request.params.applicationId),
    });
    response.set("Cache-Control", "private, no-store").json({ application });
  };
  return { organizations, createOrganization, list, create, find, transition };
};
export default createApplicationController;
