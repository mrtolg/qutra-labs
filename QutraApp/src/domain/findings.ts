import { z } from "zod";

/* ============================================================
   Normalized findings, evidence, remediation and reports.
   Findings are produced by the parser framework from tool output
   or entered by hand; every finding carries a stable fingerprint
   so reimport can compute new/unchanged/changed/resolved/reopened.
   ============================================================ */

const ts = z.number().int().nonnegative();

export const Severity = z.enum(["info", "low", "medium", "high", "critical"]);
export type Severity = z.infer<typeof Severity>;

export const Confidence = z.enum(["low", "medium", "high"]);
export type Confidence = z.infer<typeof Confidence>;

export const FindingStatus = z.enum([
  "new",
  "confirmed",
  "in_progress",
  "mitigated",
  "verified",
  "reopened",
  "false_positive",
  "risk_accepted",
  "out_of_scope",
  "duplicate",
]);
export type FindingStatus = z.infer<typeof FindingStatus>;

export const FindingHistorySchema = z.object({
  at: ts,
  from: FindingStatus.optional(),
  to: FindingStatus,
  note: z.string().default(""),
});

/** Where a finding's text came from, when it was not typed or imported. */
export const FindingProvenanceSchema = z.object({
  kind: z.literal("model_draft"),
  /** The local model that wrote the draft. */
  model: z.string(),
  draftedAt: ts,
  /** Flags the tester marked "checked by me" before saving. */
  flagsResolved: z.number().int().nonnegative(),
  /** Whether the tester changed the drafted text. */
  edited: z.boolean(),
});
export type FindingProvenance = z.infer<typeof FindingProvenanceSchema>;

export const FindingSchema = z.object({
  id: z.string(),
  engagementId: z.string().optional(),
  title: z.string().min(1),
  description: z.string().default(""),
  severity: Severity.default("info"),
  confidence: Confidence.default("medium"),
  status: FindingStatus.default("new"),
  affectedTargets: z.array(z.string()).default([]),
  affectedAssets: z.array(z.string()).default([]),
  sourceTool: z.string().default(""),
  sourceRunId: z.string().optional(),
  ruleId: z.string().default(""),
  location: z.string().default(""),
  /** Stable dedupe/reimport key. */
  fingerprint: z.string(),
  firstSeen: ts,
  lastSeen: ts,
  cvssVector: z.string().default(""),
  cvssScore: z.number().min(0).max(10).optional(),
  cvssVersion: z.string().default(""),
  cwe: z.array(z.string()).default([]),
  cve: z.array(z.string()).default([]),
  attack: z.array(z.string()).default([]),
  reproduction: z.string().default(""),
  impact: z.string().default(""),
  remediation: z.string().default(""),
  references: z.array(z.string()).default([]),
  /** The evidence that supports this finding; see domain/lab/evidenceLinks. */
  evidenceIds: z.array(z.string()).default([]),
  assignee: z.string().default(""),
  dueAt: ts.optional(),
  tags: z.array(z.string()).default([]),
  duplicateOfId: z.string().optional(),
  falsePositiveReason: z.string().default(""),
  riskAcceptanceId: z.string().optional(),
  importBatchId: z.string().optional(),
  parserVersion: z.string().default(""),
  history: z.array(FindingHistorySchema).default([]),
  provenance: FindingProvenanceSchema.optional(),
  demo: z.boolean().default(false),
  createdAt: ts,
  updatedAt: ts,
});
export type Finding =z.infer<typeof FindingSchema>;

/** The built-in checks a retest can run again from saved evidence. */
export const CheckTool = z.enum(["http", "tls", "rdap"]);
export type CheckTool = z.infer<typeof CheckTool>;

/** What produced a built-in check's evidence: the target as it was sent,
    and the scope revision it was sent under. */
export const EvidenceCheckSchema = z.object({
  tool: CheckTool,
  target: z.string().min(1),
  scopeRevision: z.number().int().nonnegative().optional(),
});
export type EvidenceCheck = z.infer<typeof EvidenceCheckSchema>;

export const EvidenceSchema = z.object({
  id: z.string(),
  /** The first finding this supports, kept for earlier versions. The links
      are `Finding.evidenceIds`; read them through domain/lab/evidenceLinks. */
  findingId: z.string().optional(),
  engagementId: z.string().optional(),
  /** Its number in the investigation, once stored: see lab/evidenceNumbers. */
  number: z.number().int().positive().optional(),
  /** Provenance links used for real relationships (not the free-text `source`). */
  runId: z.string().optional(),
  targetId: z.string().optional(),
  /** The investigation file a built-in analysis read. */
  fileId: z.string().optional(),
  kind: z.enum([
    "screenshot",
    "file",
    "text",
    "output",
    "artifact",
    "mail_attachment",
    "link",
    "note_ref",
    "observation",
  ]).default("text"),
  /** For `observation`: the pinned observations, `<run id>:<n>`. */
  observationIds: z.array(z.string()).optional(),
  /** For `observation`: the run's raw output, under `<appData>\lab`, and its
      SHA-256 when it was written, so the chain can be checked again. */
  rawRef: z.object({ relPath: z.string(), sha256: z.string() }).optional(),
  /** Set when a built-in check's result is saved, so a retest can run it again. */
  check: EvidenceCheckSchema.optional(),
  title: z.string().min(1),
  content: z.string().default(""),
  path: z.string().default(""),
  sha256: z.string().default(""),
  capturedAt: ts,
  source: z.string().default(""),
  sensitivity: z.enum(["normal", "sensitive"]).default("normal"),
  includeInReport: z.boolean().default(true),
  demo: z.boolean().default(false),
  createdAt: ts,
});
export type Evidence = z.infer<typeof EvidenceSchema>;

export const RemediationSchema = z.object({
  id: z.string(),
  findingId: z.string(),
  title: z.string().min(1),
  description: z.string().default(""),
  status: z.enum(["open", "in_progress", "done"]).default("open"),
  taskId: z.string().optional(),
  dueAt: ts.optional(),
  demo: z.boolean().default(false),
  createdAt: ts,
  updatedAt: ts,
});
export type Remediation = z.infer<typeof RemediationSchema>;

export const RiskAcceptanceSchema = z.object({
  id: z.string(),
  findingId: z.string(),
  reason: z.string().default(""),
  acceptedBy: z.string().default(""),
  until: ts.optional(),
  demo: z.boolean().default(false),
  createdAt: ts,
});
export type RiskAcceptance = z.infer<typeof RiskAcceptanceSchema>;

export const RetestOutcome = z.enum(["fixed", "not_fixed", "partly_fixed"]);
export type RetestOutcome = z.infer<typeof RetestOutcome>;

/** One check a retest ran again, or tried to: a refusal by a gate is kept. */
export const RetestCheckSchema = z.object({
  /** A built-in check ("http") or the program a file run used ("exiftool"). */
  tool: z.string(),
  /** The target sent, or the investigation file's id. */
  target: z.string(),
  state: z.enum(["ok", "failed", "refused"]),
  errorCode: z.string().optional(),
});
export type RetestCheck = z.infer<typeof RetestCheckSchema>;

/** A finding checked again after a fix: what was run, the evidence before
    and after, and the outcome the tester chose. */
export const RetestSchema = z.object({
  id: z.string(),
  findingId: z.string(),
  engagementId: z.string(),
  at: ts,
  outcome: RetestOutcome,
  note: z.string().default(""),
  before: z.array(z.string()).default([]),
  after: z.array(z.string()).default([]),
  checks: z.array(RetestCheckSchema).default([]),
  /** The scope revision the checks ran under; 0 without a scope. */
  scopeRevision: z.number().int().nonnegative().default(0),
  /** What the record said before each correction, oldest first. */
  corrections: z.array(z.object({ at: ts, outcome: RetestOutcome, note: z.string() })).default([]),
  createdAt: ts,
});
export type Retest = z.infer<typeof RetestSchema>;

/** A retest or a correction not recorded yet, kept so that closing the
    panel loses nothing. One per finding (`id` is the finding's), and one
    per retest being corrected (`id` is the retest's). */
export const RetestDraftSchema = z.object({
  id: z.string(),
  /** When it was started. */
  at: ts,
  outcome: RetestOutcome.optional(),
  note: z.string().default(""),
  /** New evidence typed but not attached. */
  evidenceText: z.string().default(""),
  /** The checks run so far, by replay key, with the evidence each left. */
  checks: z.record(z.object({ check: RetestCheckSchema, evidenceId: z.string().optional() })).default({}),
  /** Evidence attached by hand. */
  attached: z.array(z.string()).default([]),
  /** Every piece of evidence this retest added, those a second run of a
      check replaced included: none of it is the "before". */
  collected: z.array(z.string()).default([]),
});
export type RetestDraft = z.infer<typeof RetestDraftSchema>;

/** Max UTF-16 units retained on a Report row for re-download / audit. */
export const REPORT_BODY_LIMIT = 256 * 1024;

export const ReportSchema = z.object({
  id: z.string(),
  engagementId: z.string(),
  title: z.string().min(1),
  format: z.enum(["markdown", "html", "docx"]).default("markdown"),
  includedFindingIds: z.array(z.string()).default([]),
  executiveSummary: z.string().default(""),
  /** Bounded Markdown (or HTML) body for local re-download; may be truncated.
      Empty for a Word document. */
  body: z.string().default(""),
  generatedAt: ts.optional(),
  /** SHA-256 of the exported file's bytes. */
  sha256: z.string().default(""),
  demo: z.boolean().default(false),
  createdAt: ts,
  updatedAt: ts,
});
export type Report = z.infer<typeof ReportSchema>;

export const findingCollectionSchemas = {
  findings: FindingSchema,
  evidence: EvidenceSchema,
  remediations: RemediationSchema,
  riskAcceptances: RiskAcceptanceSchema,
  retests: RetestSchema,
  retestDrafts: RetestDraftSchema,
  reports: ReportSchema,
} as const;
