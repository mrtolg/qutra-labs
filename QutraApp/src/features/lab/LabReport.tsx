import { useState, type ChangeEvent } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, FileDown, FileText } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DEFAULT_REPORT_OPTIONS, type ReportOptions } from "@/domain/report/select";
import type { OmittedFinding, ReportModel } from "@/domain/report/model";
import type { ReportFormat } from "@/domain/report/record";
import { useCollection } from "@/lib/db/database";
import { useT } from "@/lib/i18n";
import { now } from "@/lib/time";
import { LabViewHeader } from "./LabViewHeader";
import type { LabViewProps } from "./labViews";
import { buildEngagementReport, reportWords } from "./reportBuild";
import { ReportSummary } from "./ReportSummary";
import { useExportReport } from "./useExportReport";

/** What goes into the file and what stays out; the export buttons point here. */
const CONTENTS_ID = "lab-report-contents";
/** A longer list of left-out findings starts closed. */
const OPEN_LIST = 5;

/**
 * The Report view: the executive summary, what the report holds and masks,
 * the buttons that save it into the investigation's folder, and the reports
 * saved so far. Both files are built from the model the preview shows.
 */
export function LabReport({ engagement }: LabViewProps) {
  const { t, locale } = useT();
  const findings = useCollection("findings");
  const evidence = useCollection("evidence");
  const retests = useCollection("retests");
  const scopes = useCollection("authorizationScopes");
  const reports = useCollection("reports");
  const exportEngagement = useExportReport();
  const [options, setOptions] = useState<ReportOptions>(DEFAULT_REPORT_OPTIONS);
  /** The format waiting for a yes, while findings would be left out. */
  const [asking, setAsking] = useState<ReportFormat | null>(null);

  if (!engagement) return <p className="lab-empty-note">{t("lab.empty")}</p>;

  const report = buildEngagementReport({
    engagement,
    scope: scopes.find((scope) => scope.id === engagement.scopeId),
    findings,
    evidence,
    retests,
    options,
    words: reportWords(t, locale),
    now: now(),
  });
  const saved = reports
    .filter((r) => r.engagementId === engagement.id)
    .sort((a, b) => b.createdAt - a.createdAt);
  const when = (ts: number) =>
    new Date(ts).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
  const left = report.model.omitted.drafts.length + report.model.omitted.dismissed.length;
  const write = (format: ReportFormat) => exportEngagement(engagement, format, options);
  const ask = (format: ReportFormat) => (left > 0 ? setAsking(format) : write(format));
  const toggle = (key: keyof ReportOptions) => (e: ChangeEvent<HTMLInputElement>) =>
    setOptions({ ...options, [key]: e.target.checked });

  return (
    <div className="lab-view-stack">
      <LabViewHeader
        icon={FileText}
        title={t("lab.view.report")}
        purpose={t("lab.report.hint")}
        action={
          <div className="lab-report__row">
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              aria-describedby={CONTENTS_ID}
              onClick={() => ask("markdown")}
            >
              {t("lab.report.exportMarkdown")}
            </button>
            <button
              type="button"
              className="btn btn--primary btn--sm"
              aria-describedby={CONTENTS_ID}
              data-guide="lab-report"
              onClick={() => ask("docx")}
            >
              <FileDown size={14} aria-hidden /> {t("lab.report.exportWord")}
            </button>
          </div>
        }
      />
      <ConfirmDialog
        open={asking !== null}
        title={t("lab.report.confirmTitle", { count: left })}
        body={omissions(t, report.model).join(" ")}
        confirmLabel={t("lab.report.confirmExport")}
        onConfirm={() => {
          if (asking) write(asking);
          setAsking(null);
        }}
        onClose={() => setAsking(null)}
      />
      <section className="lab-panel">
        <fieldset className="lab-panel__b lab-report__options">
          <legend className="lab-panel__t">{t("lab.report.options")}</legend>
          <label className="lab-check">
            <input
              type="checkbox"
              checked={options.includeDismissed}
              onChange={toggle("includeDismissed")}
            />
            {t("lab.report.includeDismissed")}
          </label>
          <label className="lab-check">
            <input type="checkbox" checked={options.mask} onChange={toggle("mask")} />
            {t("lab.report.mask")}
          </label>
          {!options.mask && (
            <p className="lab-fcard__note is-warn">
              <AlertTriangle size={13} aria-hidden /> {t("lab.report.maskOff")}
            </p>
          )}
          <ReportContents model={report.model} engagementId={engagement.id} />
        </fieldset>
      </section>
      <ReportSummary key={engagement.id} engagement={engagement} model={report.model} />
      <section className="lab-panel" aria-labelledby="lab-report-saved">
        <header className="lab-panel__h">
          <h2 id="lab-report-saved" className="lab-panel__t">
            {t("lab.report.previous")}
          </h2>
        </header>
        {saved.length === 0 ? (
          <p className="lab-panel__b lab-panel__empty">{t("lab.report.none")}</p>
        ) : (
          <ul className="lab-panel__b lab-report__saved">
            {saved.map((r) => (
              <li key={r.id}>
                <span>{when(r.createdAt)}</span>
                <span>{t(r.format === "docx" ? "lab.report.format.docx" : "lab.report.format.markdown")}</span>
                {r.sha256 && <code title={r.sha256}>SHA-256 {r.sha256.slice(0, 12)}…</code>}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="lab-panel" aria-labelledby="lab-report-preview">
        <header className="lab-panel__h">
          <h2 id="lab-report-preview" className="lab-panel__t">
            {t("lab.report.preview")}
          </h2>
        </header>
        <pre className="lab-panel__b lab-report__preview" data-testid="lab-report-preview">
          {report.markdown}
        </pre>
      </section>
    </div>
  );
}

type Translate = ReturnType<typeof useT>["t"];

/** Why findings are left out, one sentence for each reason that applies. */
const omissions = (t: Translate, { omitted }: ReportModel) => [
  ...(omitted.drafts.length > 0 ? [t("lab.report.outDrafts", { count: omitted.drafts.length })] : []),
  ...(omitted.dismissed.length > 0 ? [t("lab.report.outDismissed", { count: omitted.dismissed.length })] : []),
];

/** What the report holds, what it leaves out and why, and what it masks. */
function ReportContents({ model, engagementId }: { model: ReportModel; engagementId: string }) {
  const { t } = useT();
  const { findings, appendix, omitted } = model;
  const total = findings.length + omitted.drafts.length + omitted.dismissed.length;
  const masked = [
    model.masked.locations > 0 && t("lab.report.maskedLocations", { count: model.masked.locations }),
    model.masked.paths > 0 && t("lab.report.maskedPaths", { count: model.masked.paths }),
    model.masked.sensitive > 0 && t("lab.report.maskedSensitive", { count: model.masked.sensitive }),
  ].filter(Boolean);
  return (
    <>
      <div id={CONTENTS_ID} className="lab-report__status" role="status">
        <p>{t("lab.report.inReport", { count: findings.length, total })}</p>
        {omissions(t, model).map((reason) => (
          <p key={reason}>{reason}</p>
        ))}
        {appendix.length > 0 && <p>{t("lab.report.holdsEvidence", { count: appendix.length })}</p>}
        {omitted.evidence > 0 && <p>{t("lab.report.outEvidence", { count: omitted.evidence })}</p>}
        {masked.length > 0 && <p>{t("lab.report.masked", { list: masked.join(", ") })}</p>}
      </div>
      <LeftOut engagementId={engagementId} title={t("lab.report.showDrafts")} findings={omitted.drafts} />
      <LeftOut engagementId={engagementId} title={t("lab.report.showDismissed")} findings={omitted.dismissed} />
    </>
  );
}

/** Findings the report leaves out, each a way to the finding itself. */
function LeftOut({ title, findings, engagementId }: { title: string; findings: OmittedFinding[]; engagementId: string }) {
  if (findings.length === 0) return null;
  return (
    <details className="lab-report__left" open={findings.length <= OPEN_LIST}>
      <summary>
        {title} ({findings.length})
      </summary>
      <ul>
        {findings.map((finding) => (
          <li key={finding.id}>
            <Link to={`/lab?e=${encodeURIComponent(engagementId)}&view=findings&item=${encodeURIComponent(finding.id)}`}>
              {finding.title}
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}
