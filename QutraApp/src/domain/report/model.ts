import type { Evidence, Finding, FindingStatus, Confidence, Severity } from "@/domain/findings";
import type { AuthorizationScope, Engagement } from "@/domain/lab";
import { evidenceNumbers, evidenceOf } from "./evidenceLinks";
import { maskForReport } from "./mask";
import { selectReportFindings, type ReportOptions } from "./select";

/* What a client report says, before it is written as Markdown or as a Word
   document. Selection and masking happen here, once, so the two formats
   cannot disagree about what the client sees. Every string in the model is
   ready to print; the renderers only lay it out and add their own words. */

export const SEVERITY_ORDER: readonly Severity[] = ["critical", "high", "medium", "low", "info"];

/** Evidence text the appendix shows, in characters. */
export const EVIDENCE_TEXT_CAP = 4000;
/** Text masked past the cap, so a path or a location the cut would split is
    seen whole. */
const MASK_MARGIN = 512;

export type RetestOutcome = "fixed" | "not_fixed" | "partly_fixed";

export interface RetestEvidence {
  id: string;
  /** Null when the evidence has since been deleted. */
  sha256: string | null;
  sensitive: boolean;
}

/** A retest as the report receives it: plain data, whatever recorded it. */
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
  /** The evidence's label, on screen and in the appendix: E1, E2 … */
  ref: string;
  title: string;
}

/** Evidence from before or after a fix. `ref` and `title` are empty for a
    record the appendix does not hold. */
export interface ReportRetestEvidence extends ReportEvidenceRef {
  /** Empty when withheld or unknown. */
  sha256: string;
  withheld: boolean;
}

export interface ReportRetest {
  findingId: string;
  findingTitle: string;
  outcome: RetestOutcome;
  at: number;
  note: string;
  before: ReportRetestEvidence[];
  after: ReportRetestEvidence[];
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

/** A finding the report does not hold, for the tester only. */
export interface OmittedFinding {
  id: string;
  title: string;
}

export interface ReportModel {
  cover: ReportCover;
  scope: ReportScope | null;
  /** The tester's executive summary; empty when none was written. */
  summary: string;
  severityCounts: Record<Severity, number>;
  findings: ReportFinding[];
  retests: ReportRetest[];
  appendix: AppendixEntry[];
  /** What stays out: findings without evidence, dismissed findings, and how
      many evidence records of the findings shown are marked to stay out. */
  omitted: { drafts: OmittedFinding[]; dismissed: OmittedFinding[]; evidence: number };
  /** What masking changed. */
  masked: { locations: number; paths: number; sensitive: number };
}

/** Cut to `limit` UTF-16 units without leaving half a surrogate pair. */
function cut(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const last = text.charCodeAt(limit - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? limit - 1 : limit);
}

const named = ({ id, title }: Finding): OmittedFinding => ({ id, title });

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

  const numbers = evidenceNumbers(engagement, evidence);
  const numberOf = (item: Evidence) => numbers.get(item.id) ?? 0;
  const appendixEntry = (item: Evidence): AppendixEntry => {
    const withheld = options.mask && item.sensitivity === "sensitive";
    if (withheld) masked.sensitive += 1;
    const content = withheld || !item.content.trim() ? "" : item.content;
    return {
      ref: `E${numberOf(item)}`,
      title: mask(item.title),
      source: item.source,
      capturedAt: item.capturedAt,
      sha256: withheld ? "" : item.sha256,
      withheld,
      text: cut(mask(cut(content, EVIDENCE_TEXT_CAP + MASK_MARGIN)), EVIDENCE_TEXT_CAP),
      truncated: content.length > EVIDENCE_TEXT_CAP,
      path: withheld || content ? "" : mask(item.path),
    };
  };

  const linked = [...new Set(ordered.flatMap((finding) => evidenceOf(finding, evidence)))].sort(
    (a, b) => numberOf(a) - numberOf(b),
  );
  const shown = linked.filter((item) => item.includeInReport);
  const placed = new Map(shown.map((item) => [item.id, appendixEntry(item)]));
  const evidenceRefs = (finding: Finding): ReportEvidenceRef[] =>
    evidenceOf(finding, shown)
      .sort((a, b) => numberOf(a) - numberOf(b))
      .map((item) => {
        const { ref, title } = placed.get(item.id)!;
        return { ref, title };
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
      sourceTool: f.sourceTool === "manual" ? "" : mask(f.sourceTool),
      description: mask(f.description),
      impact: mask(f.impact),
      reproduction: mask(f.reproduction),
      remediation: mask(f.remediation),
      references: f.references.map(mask),
      evidence: evidenceRefs(f),
    }),
  );

  const position = new Map(ordered.map((f, index) => [f.id, index]));
  const retestEvidence = (item: RetestEvidence): ReportRetestEvidence => {
    const entry = placed.get(item.id);
    const withheld = options.mask && (item.sensitive || Boolean(entry?.withheld));
    return {
      ref: entry?.ref ?? "",
      title: entry?.title ?? "",
      sha256: withheld ? "" : (item.sha256 ?? ""),
      withheld,
    };
  };
  const retests = (input.retests ?? [])
    .filter((retest) => position.has(retest.findingId))
    .sort((a, b) => position.get(a.findingId)! - position.get(b.findingId)! || a.at - b.at)
    .map((retest): ReportRetest => ({
      findingId: retest.findingId,
      findingTitle: mask(retest.findingTitle),
      outcome: retest.outcome,
      at: retest.at,
      note: mask(retest.note),
      before: retest.before.map(retestEvidence),
      after: retest.after.map(retestEvidence),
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
    appendix: [...placed.values()],
    omitted: { drafts: drafts.map(named), dismissed: dismissed.map(named), evidence: linked.length - shown.length },
    masked,
  };
}
