import type { Evidence, Finding, Retest } from "@/domain/findings";
import type { AuthorizationScope, Engagement } from "@/domain/lab";
import { renderMarkdown } from "@/domain/report/markdown";
import { buildReportModel, type ReportModel } from "@/domain/report/model";
import type { ReportOptions } from "@/domain/report/select";
import { sourceParts, type ReportWords } from "@/domain/report/words";
import { retestResults } from "@/domain/retest";
import type { MessageKey } from "@/lib/i18n/en";
import { findingStatusLabel } from "./labels";

/* The investigation's report as the Rapor view previews it and saves it:
   one model for the preview, the Markdown file and the Word document, so
   each holds what the preview shows. Lab-only. */

type Translate = (key: MessageKey, params?: Record<string, string | number>) => string;

export interface LabReportWords extends ReportWords {
  /** What a masked location becomes. */
  locationHidden: string;
}

/** The report's own words in the app's language. */
export function reportWords(t: Translate, locale = "en"): LabReportWords {
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "long" });
  const dateTime = new Intl.DateTimeFormat(locale, { dateStyle: "long", timeStyle: "short" });
  return {
    title: (investigation) => t("lab.report.md.title", { title: investigation }),
    documentKind: t("lab.report.title"),
    client: t("lab.report.w.client"),
    period: t("lab.report.w.period"),
    generated: t("lab.report.md.generated"),
    preparedBy: t("lab.report.w.preparedBy"),
    executiveSummary: t("lab.report.md.executiveSummary"),
    summaryLine: (count, investigation) => t("lab.report.md.summaryLine", { count, title: investigation }),
    recordSummary: (count) => t("lab.report.md.recordSummary", { count }),
    scope: t("lab.report.w.scope"),
    noScope: t("lab.report.w.noScope"),
    allowedTargets: t("lab.report.w.allowedTargets"),
    excludedTargets: t("lab.report.w.excludedTargets"),
    authorizationRef: t("lab.report.w.authorizationRef"),
    testingWindow: t("lab.report.w.testingWindow"),
    severitySummary: t("lab.report.md.severitySummary"),
    findings: t("lab.report.md.findings"),
    finding: t("lab.insp.title.finding"),
    noFindings: t("lab.report.md.noFindings"),
    severity: t("lab.report.md.severity"),
    status: t("lab.report.md.status"),
    confidence: t("lab.report.md.confidence"),
    cvss: "CVSS",
    sourceTool: t("lab.report.md.sourceTool"),
    targets: t("lab.report.md.targets"),
    location: t("lab.report.md.location"),
    impact: t("lab.report.md.impact"),
    reproduction: t("lab.report.md.reproduction"),
    remediation: t("lab.report.md.remediation"),
    references: t("lab.report.w.references"),
    evidence: t("lab.report.md.evidence"),
    retests: t("lab.report.w.retests"),
    outcome: t("lab.report.w.outcome"),
    retestDate: t("lab.report.w.retestDate"),
    before: t("lab.report.w.before"),
    after: t("lab.report.w.after"),
    appendix: t("lab.report.w.appendix"),
    numberGaps: t("lab.report.w.numberGaps"),
    source: t("lab.report.w.source"),
    captured: t("lab.report.w.captured"),
    withheld: t("lab.report.md.withheld"),
    truncated: (chars) => t("lab.report.w.truncated", { count: chars }),
    footer: t("lab.report.md.footer"),
    page: t("lab.report.w.page"),
    severityName: (severity) => t(`lab.severity.${severity}` as MessageKey),
    statusName: (status) => findingStatusLabel(t, status),
    confidenceName: (confidence) => t(`lab.report.md.confidence.${confidence}` as MessageKey),
    outcomeName: (outcome) => t(`lab.report.w.outcome.${outcome}` as MessageKey),
    sourceName: (source) => {
      const parts = sourceParts(source);
      return parts ? t(`lab.report.w.source.${parts.kind}`, { name: parts.name }) : source;
    },
    date: (at) => date.format(at),
    dateTime: (at) => dateTime.format(at),
    locationHidden: t("lab.report.md.locationHidden"),
  };
}

export interface BuiltReport {
  model: ReportModel;
  markdown: string;
}

/** The investigation's report, as the preview shows it and the files hold it. */
export function buildEngagementReport(input: {
  engagement: Engagement;
  scope?: AuthorizationScope;
  findings: readonly Finding[];
  evidence: readonly Evidence[];
  retests: readonly Retest[];
  options: ReportOptions;
  words: LabReportWords;
  now: number;
}): BuiltReport {
  const { words, ...rest } = input;
  const model = buildReportModel({
    ...rest,
    retests: retestResults(input.findings, input.retests),
    summary: input.engagement.clientReport?.summary,
    preparedBy: input.engagement.clientReport?.preparedBy,
    locationHidden: words.locationHidden,
  });
  return { model, markdown: renderMarkdown(model, words) };
}
