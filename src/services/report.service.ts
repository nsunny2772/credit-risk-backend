import { createHash } from "node:crypto";

import {
  REPORT_CONTENT_TYPE,
  REPORT_FORMAT,
  ReportStatus,
} from "@constants/report.constants";
import createReportRepository from "@repositories/report.repository";
import type {
  ReportDependencies,
  ReportCreation,
  ReportSelection,
} from "@src/types/report.types";
import type { AssessmentSelectionInput } from "@src/types/underwriting-assessment.types";
import renderAssessmentReport from "@utils/render-assessment-report";
import { throwError } from "@utils/throw-error";

const createReportService = ({ database, storage }: ReportDependencies) => {
  const repository = createReportRepository({ database });
  const create = async (input: ReportCreation) => {
    if (!storage.configured)
      throwError(
        503,
        "STORAGE_NOT_CONFIGURED",
        "Configure private report storage",
      );
    const record = await repository.prepare({
      ...input,
      storageNamespace: storage.namespace,
    });
    if (record.storageNamespace !== storage.namespace)
      throwError(
        409,
        "REPORT_STORAGE_MISMATCH",
        "Report belongs to a different storage configuration",
      );
    if (record.snapshot.format !== REPORT_FORMAT)
      throwError(
        409,
        "REPORT_FORMAT_UNSUPPORTED",
        "Use the stored artifact for this report format",
      );
    const body = Buffer.from(renderAssessmentReport(record.snapshot));
    if (body.length > 10000000)
      throwError(
        422,
        "REPORT_SIZE_LIMIT",
        "Report exceeds the 10 MB artifact limit",
      );
    const sha256 = createHash("sha256").update(body).digest("hex");
    if (record.status === ReportStatus.READY && record.sha256 !== sha256)
      throwError(
        409,
        "REPORT_RENDERER_MISMATCH",
        "The stored report must not be regenerated with changed rendering logic",
      );
    if (record.status !== ReportStatus.READY) {
      await storage.writeObject({
        key: record.objectKey,
        body,
        byteSize: body.length,
        sha256,
        contentType: REPORT_CONTENT_TYPE,
        metadata: {
          organizationid: record.organizationId,
          assessmentid: record.assessmentId,
          reportid: record.id,
          sha256,
        },
      });
      await repository.complete({ ...input, reportId: record.id, sha256 });
    }
    return {
      id: record.id,
      version: record.version,
      status: ReportStatus.READY,
      sha256,
      format: record.snapshot.format,
    };
  };
  const download = async (input: ReportSelection) => {
    const record = await repository.find(input);
    if (record.status !== ReportStatus.READY || !record.sha256)
      throwError(409, "REPORT_NOT_READY", "Report upload is not complete");
    if (record.storageNamespace !== storage.namespace)
      throwError(
        409,
        "REPORT_STORAGE_MISMATCH",
        "Report belongs to a different storage configuration",
      );
    const download = await storage.createPresignedDownloadUrl({
      key: record.objectKey,
      fileName: `assessment-${record.assessmentId}-v${record.version}.html`,
    });
    return { ...download, sha256: record.sha256, version: record.version };
  };
  const list = async (input: AssessmentSelectionInput) => {
    const result = await repository.list(input);
    return result;
  };
  return { create, download, list };
};
export default createReportService;
