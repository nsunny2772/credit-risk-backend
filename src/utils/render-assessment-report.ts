import { REPORT_FORMAT } from "@constants/report.constants";
import type { ReportSnapshot } from "@src/types/report.types";

const escapeHtml = (value: unknown) =>
  String(value ?? "Not configured").replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ] ?? char,
  );
const renderAssessmentReport = (snapshot: ReportSnapshot) => {
  const { application, policy, humanReview } = snapshot;
  const metrics =
    snapshot.metrics?.metrics
      .map(
        (metric) =>
          `<tr><td>${escapeHtml(metric.id)}</td><td>${escapeHtml(metric.value)}</td><td>${escapeHtml(metric.unit)}</td><td>${escapeHtml(metric.status)}</td><td>${escapeHtml(metric.numerator)} / ${escapeHtml(metric.denominator)}</td></tr>`,
      )
      .join("") ?? "";
  const findings = snapshot.agents
    .map(
      (agent) =>
        `<h3>${escapeHtml(agent.name)} — ${escapeHtml(agent.status)}</h3>${agent.result?.findings.map((finding) => `<p><strong>${escapeHtml(finding.category)}</strong>: ${escapeHtml(finding.summary)}</p><ul>${finding.references.map((ref) => `<li>${escapeHtml(ref.type)} ${escapeHtml(ref.id)} ${escapeHtml(ref.quote ?? "")}</li>`).join("")}</ul>`).join("") ?? `<p>${escapeHtml(agent.errorCode ?? "No findings")}</p>`}`,
    )
    .join("");
  const sources = snapshot.agents
    .flatMap((agent) => agent.result?.policySources ?? [])
    .filter(
      (source, index, all) =>
        all.findIndex((item) => item.chunkId === source.chunkId) === index,
    )
    .map(
      (source) =>
        `<li>Policy ${escapeHtml(source.policyVersion)}, document ${escapeHtml(source.documentId)}, chunk ${escapeHtml(source.chunkId)}, pages ${source.pageStart}–${source.pageEnd}, ${escapeHtml(source.clauseReference ?? source.sectionPath.join(" / "))}</li>`,
    )
    .join("");
  const rows =
    snapshot.scoring?.results
      .map(
        (rule) =>
          `<tr><td>${escapeHtml(rule.ruleId)}</td><td>${escapeHtml(rule.metric)}</td><td>${escapeHtml(rule.observedValue)}</td><td>${escapeHtml(rule.operator)} ${escapeHtml(rule.threshold)} ${escapeHtml(rule.unit)}</td><td>${escapeHtml(rule.outcome)}</td><td>${rule.points}/${rule.possiblePoints}</td><td>${escapeHtml(rule.source.chunkId)}: ${escapeHtml(rule.source.quote)}</td></tr>`,
      )
      .join("") ?? "";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>Assessment ${escapeHtml(snapshot.assessmentId)}</title><style>body{font:15px system-ui;line-height:1.5;margin:32px;color:#14213d;max-width:1100px}table{border-collapse:collapse;width:100%;font-size:13px}td,th{border:1px solid #ccd3de;padding:8px;text-align:left;overflow-wrap:anywhere}h2{margin-top:32px;border-bottom:1px solid #ccd3de}pre{white-space:pre-wrap;overflow-wrap:anywhere}.warning{background:#fff2cc;padding:12px}@media print{body{margin:0}h2{break-after:avoid}}</style></head><body><h1>Reviewed credit-risk assessment</h1><p>${escapeHtml(application.borrowerName)} · ${escapeHtml(application.id)}</p><p>Assessment ${escapeHtml(snapshot.assessmentId)} · application revision ${snapshot.applicationRevision} · ${escapeHtml(snapshot.generatedAt)}</p><p>Prepared from persisted evidence. AI findings are decision support. The recorded outcome below is the human action.</p><h2>Human review</h2><p><strong>${escapeHtml(humanReview.action)}</strong> by ${escapeHtml(humanReview.actor)} at ${escapeHtml(humanReview.recordedAt)}</p><p>${escapeHtml(humanReview.reason)}</p><p>Limitations acknowledged: ${humanReview.acknowledgedLimitations ? "Yes" : "No"}</p><h2>Uncertainties</h2><div class="warning">${escapeHtml(snapshot.warnings.length ? snapshot.warnings.join(", ") : "No recorded warnings")}</div><h2>Application</h2><p>Product: ${escapeHtml(application.productCode)}; requested amount: ${escapeHtml(application.requestedAmountPaise)} paise (${escapeHtml(application.currency)}); term: ${application.termMonths} months</p><p>${escapeHtml(application.purpose)}</p><h2>Policy source</h2><p>${escapeHtml(policy.title)} · ${escapeHtml(policy.version)} · ${escapeHtml(policy.id)} · effective ${escapeHtml(policy.effectiveFrom)}–${escapeHtml(policy.effectiveTo ?? "open ended")}</p><p>Original SHA-256: ${escapeHtml(policy.originalSha256)}</p><h2>Financial metrics</h2><p>Formula: ${escapeHtml(snapshot.metrics?.formulaVersion)}; period: ${escapeHtml(snapshot.metrics?.period)}</p><table><thead><tr><th>Metric</th><th>Value</th><th>Unit</th><th>Status</th><th>Exact inputs</th></tr></thead><tbody>${metrics}</tbody></table><h3>Verified inputs and source references</h3><pre>${escapeHtml(JSON.stringify(snapshot.financialInputs, null, 2))}</pre><h2>Investigation findings</h2>${findings}<h2>Scoring explanation</h2><p>Rule set: ${escapeHtml(snapshot.ruleSet?.version)}; score: ${escapeHtml(snapshot.scoring?.score)} / ${escapeHtml(snapshot.scoring?.maximumScore)}; signal: ${escapeHtml(snapshot.scoring?.signal)}</p><table><thead><tr><th>Rule</th><th>Metric</th><th>Observed</th><th>Approved threshold</th><th>Outcome</th><th>Points</th><th>Source</th></tr></thead><tbody>${rows}</tbody></table><h2>Policy citations</h2><ul>${sources}</ul><h3>Approved rule provenance</h3><pre>${escapeHtml(JSON.stringify(snapshot.ruleSet?.sources ?? [], null, 2))}</pre><footer>${REPORT_FORMAT} · review event ${escapeHtml(humanReview.eventId)}</footer></body></html>`;
};
export default renderAssessmentReport;
