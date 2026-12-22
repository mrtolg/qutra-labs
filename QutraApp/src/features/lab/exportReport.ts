import { getBridge } from "@/lib/bridge";
import { getDb } from "@/lib/db/database";
import { engagementFolders, reportFileName } from "@/lib/engagementFolders";
import { sha256HexBytes } from "@/lib/hash";
import { now } from "@/lib/time";
import { buildDocx } from "@/domain/report/docx";
import { createReportRecord, REPORT_EXTENSIONS, reportDownloadName, type ReportFormat } from "@/domain/report/record";
import { DEFAULT_REPORT_OPTIONS, type ReportOptions } from "@/domain/report/select";
import type { Engagement } from "@/domain/lab";
import { buildEngagementReport, type LabReportWords } from "./reportBuild";

export interface ReportRequest {
  format: ReportFormat;
  words: LabReportWords;
  /** What names the file: "Rapor" in "Rapor 2026-10-06 1530.docx". */
  fileWord: string;
  /** The app's language, which the document is marked with for spelling. */
  language: string;
  options?: ReportOptions;
}

export interface ExportedReport {
  /** True when the report was saved into the engagement's folder. */
  folder: boolean;
  fileName: string;
  openFolder: () => Promise<unknown>;
}

const MIME: Record<ReportFormat, string> = {
  markdown: "text/markdown;charset=utf-8",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

/** The investigation's report from its current records, as the Rapor view
    previews it. */
function currentReport(engagement: Engagement, words: LabReportWords, options: ReportOptions, at: number) {
  const db = getDb();
  const saved = db.collection("engagements").get(engagement.id) ?? engagement;
  return buildEngagementReport({
    engagement: saved,
    scope: saved.scopeId ? db.collection("authorizationScopes").get(saved.scopeId) : undefined,
    findings: db.collection("findings").getAll(),
    evidence: db.collection("evidence").getAll(),
    retests: db.collection("retests").getAll(),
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
 * Builds the investigation's report as a Markdown file or a Word document and
 * records it. In the desktop app it is saved into the investigation's folder;
 * without a folder, and in the browser build, it goes to the browser's
 * download.
 */
export async function exportEngagementReport(
  engagement: Engagement,
  { format, words, fileWord, language, options = DEFAULT_REPORT_OPTIONS }: ReportRequest,
): Promise<ExportedReport> {
  const at = now();
  const { model, markdown } = currentReport(engagement, words, options, at);
  const bytes = format === "docx" ? buildDocx(model, words, { language }) : new TextEncoder().encode(markdown);
  const record = createReportRecord({
    engagementId: engagement.id,
    title: words.title(model.cover.title),
    format,
    findingIds: model.findings.map((f) => f.id),
    summary: model.summary || words.recordSummary(model.findings.length),
    body: format === "markdown" ? markdown : undefined,
    sha256: await sha256HexBytes(bytes),
    now: at,
  });
  // The record is kept only once the file is out, so a failed write leaves
  // no "saved" report behind in the list or the summary.
  const keep = () => getDb().collection("reports").put(record);

  if (engagementFolders.available()) {
    const folder = await engagementFolders.get(engagement.id).catch(() => null);
    if (folder) {
      const fileName = reportFileName(fileWord, at, REPORT_EXTENSIONS[format]);
      await (format === "docx"
        ? engagementFolders.writeDocument(engagement.id, fileName, bytes)
        : engagementFolders.write(engagement.id, fileName, markdown));
      keep();
      return { folder: true, fileName, openFolder: () => getBridge().openPath(folder.path) };
    }
  }

  const fileName = reportDownloadName(engagement.title, at, format);
  download(fileName, new Blob([bytes as BlobPart], { type: MIME[format] }));
  keep();
  return { folder: false, fileName, openFolder: async () => undefined };
}
