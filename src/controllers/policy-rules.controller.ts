import type { Request, Response } from "express";
import { z } from "zod";

import { PolicyAction } from "@constants/policy-governance.constants";
import { ruleSetSchema } from "@models/policy-rules.model";
import type { PolicyRulesService } from "@src/types/policy-rules.types";
import { throwError } from "@utils/throw-error";

const createPolicyRulesController = (service: PolicyRulesService) => {
  const create = async (request: Request, response: Response) => {
    const definition = ruleSetSchema.safeParse(request.body);
    const key = z.uuid().safeParse(request.header("Idempotency-Key"));
    const policyVersionId = z.uuid().safeParse(request.params.policyVersionId);
    if (!definition.success || !key.success || !policyVersionId.success)
      throwError(
        400,
        "INVALID_RULE_SET",
        "Provide a valid rule set, policy version and UUID Idempotency-Key",
      );
    const result = await service.create({
      identity: response.locals.identity,
      organizationId: String(request.params.organizationId),
      policyVersionId: policyVersionId.data,
      definition: definition.data,
      requestKey: key.data,
    });
    response.status(201).set("Cache-Control", "private, no-store").json(result);
  };
  const list = async (request: Request, response: Response) => {
    const policyVersionId = z.uuid().parse(request.params.policyVersionId);
    const result = await service.list({
      identity: response.locals.identity,
      organizationId: String(request.params.organizationId),
      policyVersionId,
    });
    response.set("Cache-Control", "private, no-store").json(result);
  };
  const transition = async (request: Request, response: Response) => {
    const input = z
      .object({
        action: z.enum(["review", "activate"]),
        reason: z.string().trim().min(10).max(1000),
      })
      .strict()
      .safeParse(request.body);
    const ids = z
      .object({ policyVersionId: z.uuid(), ruleSetId: z.uuid() })
      .safeParse(request.params);
    if (!input.success || !ids.success)
      throwError(
        400,
        "INVALID_RULE_TRANSITION",
        "Provide a rule set action and reason",
      );
    const result = await service.transition({
      ...input.data,
      ...ids.data,
      identity: response.locals.identity,
      organizationId: String(request.params.organizationId),
    });
    response.set("Cache-Control", "private, no-store").json(result);
  };
  const evaluate = async (request: Request, response: Response) => {
    const input = z
      .object({ ruleSetId: z.uuid().optional() })
      .strict()
      .safeParse(request.body);
    const assessmentId = z.uuid().safeParse(request.params.assessmentId);
    if (!input.success || !assessmentId.success)
      throwError(
        400,
        "INVALID_RULE_EVALUATION",
        "Provide a valid assessment and optional active rule set",
      );
    const result = await service.evaluate({
      ...input.data,
      assessmentId: assessmentId.data,
      identity: response.locals.identity,
      organizationId: String(request.params.organizationId),
      id: String(request.params.applicationId),
    });
    response.status(201).set("Cache-Control", "private, no-store").json(result);
  };
  const evaluations = async (request: Request, response: Response) => {
    const assessmentId = z.uuid().parse(request.params.assessmentId);
    const result = await service.evaluations({
      assessmentId,
      identity: response.locals.identity,
      organizationId: String(request.params.organizationId),
      id: String(request.params.applicationId),
    });
    response.set("Cache-Control", "private, no-store").json(result);
  };
  const transitionPolicy = async (request: Request, response: Response) => {
    const reason = z.string().trim().min(10).max(1000);
    const input = z
      .discriminatedUnion("action", [
        z
          .object({
            action: z.literal("approve"),
            expectedMetadataRevision: z.number().int().min(0).optional(),
            effectiveFrom: z.iso.date(),
            effectiveTo: z.iso.date().nullable().optional(),
            reason,
          })
          .strict(),
        z.object({ action: z.literal("retire"), reason }).strict(),
        z.object({ action: z.literal(PolicyAction.REJECT), reason }).strict(),
        z
          .object({
            action: z.literal(PolicyAction.REQUEST_CORRECTION),
            reason,
          })
          .strict(),
      ])
      .safeParse(request.body);
    const id = z.uuid().safeParse(request.params.policyVersionId);
    if (!input.success || !id.success)
      throwError(
        400,
        "INVALID_POLICY_TRANSITION",
        "Provide a valid policy approval or retirement request",
      );
    const result = await service.transitionPolicy({
      ...input.data,
      requestKey: z.uuid().optional().parse(request.header("Idempotency-Key")),
      policyVersionId: id.data,
      identity: response.locals.identity,
      organizationId: String(request.params.organizationId),
    });
    response.set("Cache-Control", "private, no-store").json(result);
  };
  const policyDetails = async (request: Request, response: Response) => {
    const result = await service.policyDetails({
      identity: response.locals.identity,
      organizationId: String(request.params.organizationId),
      policyVersionId: z.uuid().parse(request.params.policyVersionId),
    });
    response.set("Cache-Control", "private, no-store").json(result);
  };
  return {
    create,
    list,
    transition,
    evaluate,
    evaluations,
    transitionPolicy,
    policyDetails,
  };
};
export default createPolicyRulesController;
