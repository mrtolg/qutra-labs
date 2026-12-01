import { getBridge } from "@/lib/bridge";
import { getDb } from "@/lib/db/database";
import { engagementFolders, reportFileName } from "@/lib/engagementFolders";
import { sha256Hex } from "@/lib/hash";
import { now } from "@/lib/time";
import { createReportRecord, reportDownloadName } from "@/domain/report/record";
import { DEFAULT_REPORT_OPTIONS, type ReportOptions } from "@/domain/report/select";
import type { Engagement } from "@/domain/lab";
import { buildEngagementReport, type LabReportWords } from "./reportBuild";

export interface ExportedReport {
  /** True when the report was saved into the engagement's folder. */
  folder: boolean;
  fileName: string;
  openFolder: () => Promise<unknown>;
}

/** The investigation's report from its current records, as the Rapor view
    previews it. */
export function currentReport(engagement: Engagement, words: LabReportWords, options: ReportOptions, at: number) {
  const db = getDb();
  const saved = db.collection("engagements").get(engagement.id) ?? engagement;
  return buildEngagementReport({
    engagement: saved,
    scope: saved.scopeId ? db.collection("authorizationScopes").get(saved.scopeId) : undefined,
    findings: db.collection("findings").getAll(),
    evidence: db.collection("evidence").getAll(),
    summary: saved.clientReport?.summary,
    preparedBy: saved.clientReport?.preparedBy,
    options,
    words,
    now: at,
  });
}

function download(fileName: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Builds the investigation's Markdown report and records it. In the desktop
 * app it is saved into the investigation's folder; without a folder, and in
 * the browser build, it goes to the browser's download. `reportWord` names
 * the file ("Rapor 2026-10-06 1530.md").
 */
export async function exportEngagementReport(
  engagement: Engagement,
  reportWord: string,
  words: LabReportWords,
  options: ReportOptions = DEFAULT_REPORT_OPTIONS,
): Promise<ExportedReport> {
  const at = now();
  const { model, markdown } = currentReport(engagement, words, options, at);
  const record = createReportRecord({
    engagementId: engagement.id,
    title: words.title(model.cover.title),
    format: "markdown",
    findingIds: model.findings.map((f) => f.id),
    summary: model.summary || words.recordSummary(model.findings.length),
    body: markdown,
    sha256: await sha256Hex(markdown),
    now: at,
  });
  // The record is kept only once the file is out, so a failed write leaves
  // no "saved" report behind in the list or the summary.
  const keep = () => getDb().collection("reports").put(record);

  if (engagementFolders.available()) {
    const folder = await engagementFolders.get(engagement.id).catch(() => null);
    if (folder) {
      const fileName = reportFileName(reportWord, at);
      await engagementFolders.write(engagement.id, fileName, markdown);
      keep();
      return { folder: true, fileName, openFolder: () => getBridge().openPath(folder.path) };
    }
  }

  const fileName = reportDownloadName(engagement.title, at, "markdown");
  download(fileName, new Blob([markdown], { type: "text/markdown;charset=utf-8" }));
  keep();
  return { folder: false, fileName, openFolder: async () => undefined };
}
