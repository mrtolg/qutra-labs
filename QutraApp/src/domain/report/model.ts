import type { Evidence, Finding, FindingStatus, Confidence, Severity } from "@/domain/findings";
import type { AuthorizationScope, Engagement } from "@/domain/lab";
import { maskForReport } from "./mask";
import { selectReportFindings, type ReportOptions } from "./select";

/* What a client report says, before it is written as Markdown or as a Word
   document. Selection and masking happen here, once, so the two formats
   cannot disagree about what the client sees. Every string in the model is
   ready to print; the renderers only lay it out and add their own words. */

export const SEVERITY_ORDER: readonly Severity[] = ["critical", "high", "medium", "low", "info"];

/** Evidence text the appendix shows, in characters. Masking stops there too. */
export const EVIDENCE_TEXT_CAP = 4000;

export type RetestOutcome = "fixed" | "not_fixed" | "partly_fixed";

export interface RetestEvidence {
  title: string;
  sha256: string;
}

/** A retest as the report receives it. */
export interface RetestInput {
  findingId: string;
  findingTitle: string;
  outcome: RetestOutcome;
  at: number;
  note: string;
  before: RetestEvidence[];
  after: RetestEvidence[];
}

export interface ReportModelInput {
  engagement: Engagement;
  /** The investigation's authorisation scope, when it has one. */
  scope?: AuthorizationScope;
  /** Every finding and evidence row; those of other investigations are ignored. */
  findings: readonly Finding[];
  evidence: readonly Evidence[];
  retests?: readonly RetestInput[];
  summary?: string;
  preparedBy?: string;
  options: ReportOptions;
  /** What a masked location becomes, in the reader's language. */
  locationHidden: string;
  now: number;
}

export interface ReportCover {
  title: string;
  client: string;
  start?: number;
  end?: number;
  generatedAt: number;
  preparedBy: string;
}

export interface ReportScope {
  allowed: string[];
  excluded: string[];
  authorizationRef: string;
  windowStart?: number;
  windowEnd?: number;
}

export interface ReportEvidenceRef {
  /** The evidence's label in the appendix: A1, A2 … */
  ref: string;
  title: string;
}

export interface ReportFinding {
  id: string;
  title: string;
  severity: Severity;
  status: FindingStatus;
  confidence: Confidence;
  cvss: { score?: number; vector: string; version: string } | null;
  cwe: string[];
  cve: string[];
  targets: string[];
  location: string;
  sourceTool: string;
  description: string;
  impact: string;
  reproduction: string;
  remediation: string;
  references: string[];
  evidence: ReportEvidenceRef[];
}

export interface AppendixEntry {
  ref: string;
  title: string;
  source: string;
  capturedAt: number;
  /** Empty when withheld or never recorded. */
  sha256: string;
  /** Sensitive evidence named without its hash or content. */
  withheld: boolean;
  /** The evidence text, cut at EVIDENCE_TEXT_CAP; empty for a file. */
  text: string;
  truncated: boolean;
  /** For evidence without text: the file it names. */
  path: string;
}

export interface ReportModel {
  cover: ReportCover;
  scope: ReportScope | null;
  /** The tester's executive summary; empty when none was written. */
  summary: string;
  severityCounts: Record<Severity, number>;
  findings: ReportFinding[];
  retests: RetestInput[];
  appendix: AppendixEntry[];
  /** What the selection rules left out. */
  omitted: { drafts: number; dismissed: number };
  /** What masking changed. */
  masked: { locations: number; paths: number; sensitive: number };
}

const bySeverity = (a: Finding, b: Finding) =>
  SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity) || b.updatedAt - a.updatedAt;

export function buildReportModel(input: ReportModelInput): ReportModel {
  const { engagement, options } = input;
  const findings = input.findings.filter((f) => f.engagementId === engagement.id);
  const evidence = input.evidence.filter((e) => e.engagementId === engagement.id);
  const { included, drafts, dismissed } = selectReportFindings(findings, evidence, options);
  const ordered = [...included].sort(bySeverity);

  const masked = { locations: 0, paths: 0, sensitive: 0 };
  const mask = (text: string): string => {
    if (!options.mask || !text) return text;
    const result = maskForReport(text, input.locationHidden);
    masked.locations += result.locations;
    masked.paths += result.paths;
    return result.text;
  };

  const appendix: AppendixEntry[] = [];
  const appendixEntry = (item: Evidence): AppendixEntry => {
    const withheld = options.mask && item.sensitivity === "sensitive";
    if (withheld) masked.sensitive += 1;
    const content = withheld ? "" : item.content.trim() ? item.content.slice(0, EVIDENCE_TEXT_CAP) : "";
    return {
      ref: `A${appendix.length + 1}`,
      title: mask(item.title),
      source: item.source,
      capturedAt: item.capturedAt,
      sha256: withheld ? "" : item.sha256,
      withheld,
      text: mask(content),
      truncated: !withheld && item.content.length > EVIDENCE_TEXT_CAP,
      path: withheld || content ? "" : mask(item.path),
    };
  };

  const placed = new Map<string, AppendixEntry>();
  const evidenceOf = (finding: Finding): ReportEvidenceRef[] =>
    evidence
      .filter((item) => item.includeInReport && (item.findingId === finding.id || finding.evidenceIds.includes(item.id)))
      .map((item) => {
        let entry = placed.get(item.id);
        if (!entry) {
          entry = appendixEntry(item);
          placed.set(item.id, entry);
          appendix.push(entry);
        }
        return { ref: entry.ref, title: entry.title };
      });

  const reportFindings = ordered.map(
    (f): ReportFinding => ({
      id: f.id,
      title: mask(f.title),
      severity: f.severity,
      status: f.status,
      confidence: f.confidence,
      cvss:
        f.cvssScore !== undefined || f.cvssVector
          ? { score: f.cvssScore, vector: f.cvssVector, version: f.cvssVersion }
          : null,
      cwe: [...f.cwe],
      cve: [...f.cve],
      targets: f.affectedTargets.map(mask),
      location: mask(f.location),
      sourceTool: mask(f.sourceTool),
      description: mask(f.description),
      impact: mask(f.impact),
      reproduction: mask(f.reproduction),
      remediation: mask(f.remediation),
      references: f.references.map(mask),
      evidence: evidenceOf(f),
    }),
  );

  const position = new Map(ordered.map((f, index) => [f.id, index]));
  const retests = (input.retests ?? [])
    .filter((retest) => position.has(retest.findingId))
    .sort((a, b) => position.get(a.findingId)! - position.get(b.findingId)! || a.at - b.at)
    .map((retest) => ({
      ...retest,
      findingTitle: mask(retest.findingTitle),
      note: mask(retest.note),
      before: retest.before.map((item) => ({ ...item, title: mask(item.title) })),
      after: retest.after.map((item) => ({ ...item, title: mask(item.title) })),
    }));

  const scope = input.scope
    ? {
        allowed: input.scope.allowedTargets.map(mask),
        excluded: input.scope.excludedTargets.map(mask),
        authorizationRef: mask(input.scope.authorizationRef),
        windowStart: input.scope.windowStart,
        windowEnd: input.scope.windowEnd,
      }
    : null;

  const severityCounts = Object.fromEntries(
    SEVERITY_ORDER.map((severity) => [severity, ordered.filter((f) => f.severity === severity).length]),
  ) as Record<Severity, number>;

  return {
    cover: {
      title: mask(engagement.title),
      client: mask(engagement.clientLabel),
      start: engagement.startAt,
      end: engagement.endAt,
      generatedAt: input.now,
      preparedBy: (input.preparedBy ?? "").trim(),
    },
    scope,
    summary: mask((input.summary ?? "").trim()),
    severityCounts,
    findings: reportFindings,
    retests,
    appendix,
    omitted: { drafts, dismissed },
    masked,
  };
}
