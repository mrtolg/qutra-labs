import { REPORT_BODY_LIMIT, ReportSchema, type Report } from "@/domain/findings";
import { createId } from "@/lib/id";

export type ReportFormat = "markdown" | "docx";

export interface ReportRecordInput {
  engagementId: string;
  title: string;
  format: ReportFormat;
  findingIds: readonly string[];
  summary: string;
  /** The Markdown text, kept (bounded) for re-download; none for a Word file. */
  body?: string;
  /** SHA-256 of the file as written. */
  sha256: string;
  now: number;
}

/** The `reports` row that records an exported file. */
export function createReportRecord(input: ReportRecordInput): Report {
  const body = input.body ?? "";
  return ReportSchema.parse({
    id: createId("rpt"),
    engagementId: input.engagementId,
    title: input.title,
    format: input.format,
    includedFindingIds: [...input.findingIds],
    executiveSummary: input.summary,
    body: body.length > REPORT_BODY_LIMIT ? `${body.slice(0, REPORT_BODY_LIMIT)}\n…[truncated]` : body,
    generatedAt: input.now,
    sha256: input.sha256,
    demo: false,
    createdAt: input.now,
    updatedAt: input.now,
  });
}

export const REPORT_EXTENSIONS = { markdown: "md", docx: "docx" } as const satisfies Record<ReportFormat, string>;

/** A file name for the browser's download. */
export function reportDownloadName(investigation: string, at: number, format: ReportFormat): string {
  const slug =
    investigation
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48) || "engagement";
  const day = new Date(at).toISOString().slice(0, 10);
  return `qutra-report-${slug}-${day}.${REPORT_EXTENSIONS[format]}`;
}
