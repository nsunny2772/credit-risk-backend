import { createHash } from "node:crypto";

import { v4 as uuid } from "uuid";

import {
  FINANCIAL_ERRORS,
  FinancialInputType,
} from "@constants/financial-metrics.constants";
import { BorrowerExtractionStatus } from "@constants/borrower-extraction.constants";
import { financialCalculationSchema } from "@models/financial-metrics.model";
import { normalizedDocumentSchema } from "@models/extraction.model";
import { FinancialMetricRunEntity } from "@src/entities/financialMetricRun.entity";
import { ApplicationEntity } from "@src/entities/application.entity";
import { BorrowerExtractionEntity } from "@src/entities/borrowerExtraction.entity";
import { DocumentEntity } from "@src/entities/document.entity";
import createTenantService from "@services/tenant.service";
import { recordAuditEvent } from "@repositories/audit.repository";
import type {
  FinancialMetricsDependencies,
  CalculateMetricsInput,
} from "@src/types/financial-metrics.types";
import type { ApplicationSelectionInput } from "@src/types/repository.types";
import { requireEntityManager } from "@utils/entity-manager";
import calculateFinancialMetrics from "@utils/financial-metrics";
import { throwError } from "@utils/throw-error";

const createFinancialMetricsRepository = ({
  database,
  storage,
}: FinancialMetricsDependencies) => {
  const tenants = createTenantService(database);
  const calculate = async ({
    identity,
    organizationId,
    id,
    calculation,
  }: CalculateMetricsInput) => {
    const parsed = financialCalculationSchema.safeParse(calculation);
    if (!parsed.success) {
      const { code, message } = FINANCIAL_ERRORS.INVALID;
      throwError(400, code, message);
    }
    const result = await tenants.authorized({
      identity,
      organizationId,
      allowed: ["owner", "admin", "reviewer"],
      run: async (db, actor) => {
        const manager = requireEntityManager(db);
        const application = await manager
          .getRepository(ApplicationEntity)
          .findOne({
            where: { organizationId, id },
            lock: { mode: "pessimistic_read" },
          });
        if (!application) {
          const { code, message } = FINANCIAL_ERRORS.SOURCE;
          throwError(404, code, message);
        }
        const documents = new Map<
          string,
          ReturnType<typeof normalizedDocumentSchema.parse>
        >();
        for (const input of parsed.data.inputs) {
          let source = documents.get(input.extractionId);
          if (!source) {
            const document = await manager
              .getRepository(DocumentEntity)
              .findOneBy({
                organizationId,
                id: input.documentId,
                applicationId: id,
              });
            const extraction = await manager
              .getRepository(BorrowerExtractionEntity)
              .findOneBy({
                organizationId,
                id: input.extractionId,
                documentId: input.documentId,
                status: BorrowerExtractionStatus.REVIEW_REQUIRED,
              });
            if (
              !document ||
              !extraction?.normalized ||
              document.sha256 !== extraction.sourceSha256 ||
              document.storageNamespace !== storage.namespace
            ) {
              const { code, message } = FINANCIAL_ERRORS.SOURCE;
              throwError(422, code, message);
            }
            const bytes = await storage.readObject({
              key: extraction.normalized.key,
              maxBytes: 10000000,
            });
            if (
              bytes.length !== extraction.normalized.bytes ||
              createHash("sha256").update(bytes).digest("hex") !==
                extraction.normalized.sha256
            ) {
              const { code, message } = FINANCIAL_ERRORS.SOURCE;
              throwError(422, code, message);
            }
            const artifact: unknown = JSON.parse(bytes.toString("utf8"));
            const documentValue =
              artifact && typeof artifact === "object" && "document" in artifact
                ? artifact.document
                : null;
            source = normalizedDocumentSchema.parse(documentValue);
            if (
              source.documentId !== input.documentId ||
              source.sourceSha256 !== document.sha256
            ) {
              const { code, message } = FINANCIAL_ERRORS.SOURCE;
              throwError(422, code, message);
            }
            documents.set(input.extractionId, source);
          }
          if (source.documentId !== input.documentId) {
            const { code, message } = FINANCIAL_ERRORS.SOURCE;
            throwError(422, code, message);
          }
          const element = source.pages
            .find((page) => page.pageNumber === input.page)
            ?.elements.find((element) => element.id === input.elementId);
          const exactSource =
            element &&
            (element.text.trim() === input.quote ||
              element.table?.cells.some(
                (cell) => cell.text.trim() === input.quote,
              ));
          if (!exactSource) {
            const { code, message } = FINANCIAL_ERRORS.SOURCE;
            throwError(422, code, message);
          }
          const cleaned = input.quote.replace(/^(?:₹|INR)\s*/, "").trim();
          if (
            !/^-?(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3})(?:\.\d{1,2})?$/.test(
              cleaned,
            )
          ) {
            const { code, message } = FINANCIAL_ERRORS.AMOUNT;
            throwError(422, code, message);
          }
          const negative = cleaned.startsWith("-");
          const [whole = "", fraction = ""] = cleaned
            .replace(/[-,]/g, "")
            .split(".");
          if (!whole) {
            const { code, message } = FINANCIAL_ERRORS.AMOUNT;
            throwError(422, code, message);
          }
          const amount =
            (BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"))) *
            (negative ? -1n : 1n);
          if (
            amount !== BigInt(input.amountPaise) ||
            (input.type !== FinancialInputType.OPERATING_INCOME && amount < 0n)
          ) {
            const { code, message } = FINANCIAL_ERRORS.AMOUNT;
            throwError(422, code, message);
          }
        }
        const runId = uuid();
        const computed = calculateFinancialMetrics(parsed.data);
        await manager.getRepository(FinancialMetricRunEntity).insert({
          organizationId,
          id: runId,
          applicationId: id,
          applicationRevision: application.revision,
          inputs: parsed.data,
          result: computed,
          verifiedBy: actor.subject,
        });
        await recordAuditEvent({
          db,
          actor,
          action: "financial_metrics.verified_and_calculated",
          resourceId: runId,
          details: {
            applicationId: id,
            formulaVersion: computed.formulaVersion,
            inputCount: parsed.data.inputs.length,
          },
        });
        return {
          id: runId,
          applicationId: id,
          applicationRevision: application.revision,
          ...computed,
          verification: "human_verified",
          verifiedBy: actor.subject,
        };
      },
    });
    return result;
  };
  const list = async ({
    identity,
    organizationId,
    id,
  }: ApplicationSelectionInput) => {
    const result = await tenants.authorized({
      identity,
      organizationId,
      allowed: ["owner", "admin", "analyst", "reviewer"],
      run: async (db) => {
        const runs = await requireEntityManager(db)
          .getRepository(FinancialMetricRunEntity)
          .find({
            where: { organizationId, applicationId: id },
            order: { createdAt: "DESC", id: "DESC" },
            take: 20,
          });
        return { runs };
      },
    });
    return result;
  };
  return { calculate, list };
};
export default createFinancialMetricsRepository;
