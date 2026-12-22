import type { Confidence, FindingStatus, RetestOutcome, Severity } from "@/domain/findings";
import { splitCitations } from "@/domain/lab/evidenceNumbers";
import type { ReportFinding, ReportModel } from "./model";

/** The report's own words and date formats, in the reader's language. Both
    renderers take the same set, so a heading reads the same in either file. */
export interface ReportWords {
  /** The document's heading: "<investigation> — report". */
  title: (investigation: string) => string;
  /** What the document is, above the investigation's name on a cover. */
  documentKind: string;
  client: string;
  period: string;
  generated: string;
  preparedBy: string;
  executiveSummary: string;
  /** The summary when none is written. */
  summaryLine: (count: number, investigation: string) => string;
  /** The saved record's short summary. */
  recordSummary: (count: number) => string;
  scope: string;
  noScope: string;
  allowedTargets: string;
  excludedTargets: string;
  authorizationRef: string;
  testingWindow: string;
  severitySummary: string;
  findings: string;
  /** The findings table's first column. */
  finding: string;
  noFindings: string;
  severity: string;
  status: string;
  confidence: string;
  cvss: string;
  sourceTool: string;
  targets: string;
  location: string;
  impact: string;
  reproduction: string;
  remediation: string;
  references: string;
  evidence: string;
  retests: string;
  outcome: string;
  retestDate: string;
  before: string;
  after: string;
  appendix: string;
  /** Said when the appendix's numbers have gaps. */
  numberGaps: string;
  source: string;
  captured: string;
  withheld: string;
  /** Under evidence text the appendix cut. */
  truncated: (chars: number) => string;
  footer: string;
  page: string;
  severityName: (severity: Severity) => string;
  statusName: (status: FindingStatus) => string;
  confidenceName: (confidence: Confidence) => string;
  outcomeName: (outcome: RetestOutcome) => string;
  /** Where a piece of evidence came from, from its stored source. */
  sourceName: (source: string) => string;
  date: (at: number) => string;
  dateTime: (at: number) => string;
}

/** A stored source as its kind and what it names: "builtin:http" is a
    built-in check called http. A run's id says nothing to a reader, so it is
    left out. */
export function sourceParts(source: string): { kind: "builtin" | "analysis" | "tool" | "import" | "run" | "manual"; name: string } | null {
  if (source === "manual") return { kind: "manual", name: "" };
  const [, kind, name] = /^(builtin|analysis|tool|import|run):(.+)$/s.exec(source) ?? [];
  if (!kind || !name) return null;
  if (kind === "run") return { kind, name: "" };
  const acronym = /^(?:http|tls|rdap|sarif|pe)$/.test(name);
  return { kind: kind as "builtin", name: acronym ? name.toUpperCase() : name };
}

/** Whether a number is missing: one before the last shown, or one a
    finding's text cites. */
export function hasNumberGaps({ findings, appendix }: Pick<ReportModel, "findings" | "appendix">): boolean {
  const shown = new Set(appendix.map(({ ref }) => ref));
  return (
    appendix.some(({ ref }, index) => ref !== `E${index + 1}`) ||
    findings
      .flatMap((f) => [f.description, f.impact, f.reproduction, f.remediation].flatMap(splitCitations))
      .some((part) => typeof part !== "string" && part.numbers.some((number) => !shown.has(`E${number}`)))
  );
}

/** "1 March 2026 – 5 March 2026", or the one date that is known. */
export function periodText(w: ReportWords, start?: number, end?: number): string {
  return [start, end].filter((at): at is number => at !== undefined).map(w.date).join(" – ");
}

/** The score, then the vector: "7.5 · CVSS:3.1/AV:N/…". */
export function cvssText(cvss: ReportFinding["cvss"]): string {
  return cvss ? [cvss.score?.toFixed(1), cvss.vector].filter(Boolean).join(" · ") : "";
}

const OUTCOMES: Record<RetestOutcome, string> = {
  fixed: "Fixed",
  not_fixed: "Not fixed",
  partly_fixed: "Partly fixed",
};

const SOURCES = {
  builtin: (name: string) => `Built-in check: ${name}`,
  analysis: (name: string) => `Built-in file analysis: ${name}`,
  tool: (name: string) => `Program: ${name}`,
  import: (name: string) => `Imported scan: ${name}`,
  run: () => "Program output",
  manual: () => "Added by the tester",
};

/** English words with dates in UTC, so a test reads the same anywhere. */
export const ENGLISH_WORDS: ReportWords = {
  title: (investigation) => `${investigation} — report`,
  documentKind: "Investigation report",
  client: "Client",
  period: "Investigation period",
  generated: "Generated",
  preparedBy: "Prepared by",
  executiveSummary: "Executive summary",
  summaryLine: (count, investigation) => `Findings in ${investigation}: ${count}.`,
  recordSummary: (count) => `${count} finding(s).`,
  scope: "Scope",
  noScope: "No authorisation scope is recorded for this investigation.",
  allowedTargets: "Allowed targets",
  excludedTargets: "Excluded targets",
  authorizationRef: "Authorisation reference",
  testingWindow: "Testing window",
  severitySummary: "Severity summary",
  findings: "Findings",
  finding: "Finding",
  noFindings: "No findings included.",
  severity: "Severity",
  status: "Status",
  confidence: "Confidence",
  cvss: "CVSS",
  sourceTool: "Source tool",
  targets: "Targets",
  location: "Location",
  impact: "Impact",
  reproduction: "Reproduction",
  remediation: "Remediation",
  references: "References",
  evidence: "Evidence",
  retests: "Retest results",
  outcome: "Outcome",
  retestDate: "Retested",
  before: "Before",
  after: "After",
  appendix: "Evidence appendix",
  numberGaps:
    "Evidence keeps its number from the investigation. A number missing here belongs to evidence that is not part of this report.",
  source: "Source",
  captured: "Captured",
  withheld: "content withheld: sensitive",
  truncated: (chars) => `Shortened to the first ${chars} characters.`,
  footer: "Generated by Qutra Labs from local investigation data. Review it before sharing.",
  page: "Page",
  severityName: (severity) => severity,
  statusName: (status) => status,
  confidenceName: (confidence) => confidence,
  outcomeName: (outcome) => OUTCOMES[outcome],
  sourceName: (source) => {
    const parts = sourceParts(source);
    return parts ? SOURCES[parts.kind](parts.name) : source;
  },
  date: (at) => new Date(at).toISOString().slice(0, 10),
  dateTime: (at) => `${new Date(at).toISOString().slice(0, 16).replace("T", " ")} UTC`,
};
