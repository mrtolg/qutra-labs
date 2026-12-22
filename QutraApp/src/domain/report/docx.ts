import type { Severity } from "@/domain/findings";
import { splitCitations, type Citation } from "@/domain/lab/evidenceNumbers";
import { zipStore } from "@/lib/zipStore";
import {
  SEVERITY_ORDER,
  type AppendixEntry,
  type ReportEvidenceRef,
  type ReportFinding,
  type ReportModel,
  type ReportRetest,
} from "./model";
import { cvssText, ENGLISH_WORDS, hasNumberGaps, periodText, type ReportWords } from "./words";
import {
  ACCENT,
  BAR_EMPTY,
  bookmark,
  contentTypesPart,
  corePropertiesPart,
  documentPart,
  fontTablePart,
  footerPart,
  link,
  numberingPart,
  paragraph,
  relationshipsPart,
  RELATIONSHIP_TYPES,
  run,
  settingsPart,
  stylesPart,
  table,
  TEXT_WIDTH,
  type Relationship,
} from "./wordml";

/* The report model as a Word document: the same sections as the Markdown
   file, in one plain style, packed as a store-only ZIP. */

export interface DocxOptions {
  /** The document's language for spelling and hyphenation ("tr-TR"). */
  language: string;
}

const LABEL_WIDTH = 2300;
const LANGUAGE_TAG = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;

const linesOf = (text: string) => text.replace(/\r\n?/g, "\n").split("\n");

/** Prose: one paragraph per line, blank lines dropped. */
const prose = (text: string) =>
  linesOf(text)
    .filter((line) => line.trim())
    .map((line) => paragraph(run(line)))
    .join("");

/** Prose of a finding: a citation links to its evidence in the appendix, or
    stays plain text when that evidence is not in the report. */
const citedProse = (text: string, shown: ReadonlySet<string>) =>
  linesOf(text)
    .filter((line) => line.trim())
    .map((line) => paragraph(splitCitations(line).map((part) => (typeof part === "string" ? run(part) : citation(part, shown))).join("")))
    .join("");

const citation = ({ numbers }: Citation, shown: ReadonlySet<string>) =>
  run("[") +
  numbers
    .map((number) => `E${number}`)
    .map((ref) => (shown.has(ref) ? link(ref, evidenceBookmark(ref)) : run(ref)))
    .join(run(", ")) +
  run("]");

const cell = (text: string) => paragraph(run(text), { style: "TableText" });
const label = (text: string) => paragraph(run(text), { style: "TableLabel" });

/** Filled steps out of four; informational has none, only outlines. */
const SEVERITY_STEPS: Record<Severity, number> = { critical: 4, high: 3, medium: 2, low: 1, info: 0 };
const SQUARE = "\u25A0";
const OUTLINE = "\u25A1";

/** The severity as a bar and its word, so it reads the same in black and white. */
function severityRuns(severity: Severity, w: ReportWords, bold = false): string {
  const filled = SEVERITY_STEPS[severity];
  const bar =
    filled === 0
      ? run(OUTLINE.repeat(4), { font: "symbol", color: ACCENT })
      : run(SQUARE.repeat(filled), { font: "symbol", color: ACCENT }) +
        run(SQUARE.repeat(4 - filled), { font: "symbol", color: BAR_EMPTY });
  return bar + run(`  ${w.severityName(severity)}`, { bold });
}

const severityCell = (severity: Severity, w: ReportWords) => paragraph(severityRuns(severity, w, true), { style: "TableText" });

type Fact = [label: string, value: string, content?: string];

/** A two-column table of labelled facts; rows with no value are left out.
    `content` replaces the value's plain paragraph. */
function facts(rows: readonly Fact[]): string {
  const shown = rows.filter(([, value]) => value);
  if (shown.length === 0) return "";
  return table(
    [LABEL_WIDTH, TEXT_WIDTH - LABEL_WIDTH],
    shown.map(([name, value, content]) => [label(name), content ?? cell(value)]),
  );
}

const evidenceBookmark = (ref: string) => `evidence_${ref}`;
const findingBookmark = (index: number) => `finding_${index + 1}`;

/** "E1, E2", each a link to its entry in the appendix. */
const evidenceLinks = (refs: readonly ReportEvidenceRef[]) =>
  refs.map((ref) => link(ref.ref, evidenceBookmark(ref.ref))).join(run(", "));

class Body {
  private readonly out: string[] = [];
  private bookmarks = 0;
  /** Whether any bullet was written, so the numbering part is needed. */
  bullets = false;

  add(...xml: string[]) {
    this.out.push(...xml);
  }
  heading(level: 1 | 2 | 3, text: string, options: { newPage?: boolean; bookmark?: string } = {}) {
    let runs = run(text);
    if (options.bookmark) {
      runs = bookmark(runs, options.bookmark, this.bookmarks);
      this.bookmarks += 1;
    }
    this.out.push(paragraph(runs, { style: `Heading${level}`, newPage: options.newPage }));
  }
  bullet(runs: string) {
    this.bullets = true;
    this.out.push(paragraph(runs, { bullet: true }));
  }
  toString() {
    return this.out.join("");
  }
}

function cover(body: Body, model: ReportModel, w: ReportWords) {
  const { cover } = model;
  body.add(paragraph(run(w.documentKind), { style: "CoverKind" }), paragraph(run(cover.title), { style: "Title" }));
  if (cover.client) body.add(paragraph(run(cover.client), { style: "Subtitle" }));
  for (const [name, value] of [
    [w.period, periodText(w, cover.start, cover.end)],
    [w.generated, w.dateTime(cover.generatedAt)],
    [w.preparedBy, cover.preparedBy],
  ] as const) {
    if (value) body.add(paragraph(run(`${name}: ${value}`), { style: "Meta" }));
  }
}

function scope(body: Body, model: ReportModel, w: ReportWords) {
  body.heading(1, w.scope);
  if (!model.scope) {
    body.add(paragraph(run(w.noScope, { italic: true })));
    return;
  }
  const { allowed, excluded, authorizationRef, windowStart, windowEnd } = model.scope;
  body.add(
    facts([
      [w.allowedTargets, allowed.join(", ")],
      [w.excludedTargets, excluded.join(", ")],
      [w.authorizationRef, authorizationRef],
      [w.testingWindow, periodText(w, windowStart, windowEnd)],
    ]),
  );
}

function severitySummary(body: Body, model: ReportModel, w: ReportWords) {
  body.heading(1, w.severitySummary);
  body.add(
    table(
      [2600, 1400],
      SEVERITY_ORDER.map((severity) => [severityCell(severity, w), cell(String(model.severityCounts[severity]))]),
    ),
  );
}

function findingsOverview(body: Body, model: ReportModel, w: ReportWords) {
  const [severity, status, evidence] = [2250, 1650, 1300];
  body.add(
    table(
      [TEXT_WIDTH - severity - status - evidence, severity, status, evidence],
      [
        [w.finding, w.severity, w.status, w.evidence].map(label),
        ...model.findings.map((f, index) => [
          paragraph(link(f.title, findingBookmark(index)), { style: "TableText" }),
          severityCell(f.severity, w),
          cell(w.statusName(f.status)),
          paragraph(evidenceLinks(f.evidence), { style: "TableText" }),
        ]),
      ],
      true,
    ),
  );
}

function finding(body: Body, f: ReportFinding, index: number, shown: ReadonlySet<string>, w: ReportWords) {
  body.heading(2, f.title, { bookmark: findingBookmark(index) });
  body.add(
    facts([
      [w.severity, f.severity, severityCell(f.severity, w)],
      [w.status, w.statusName(f.status)],
      [w.confidence, w.confidenceName(f.confidence)],
      [w.cvss, cvssText(f.cvss)],
      ["CWE", f.cwe.join(", ")],
      ["CVE", f.cve.join(", ")],
      [w.sourceTool, f.sourceTool],
      [w.targets, f.targets.join(", ")],
      [w.location, f.location],
    ]),
  );
  if (f.description.trim()) body.add(citedProse(f.description, shown));
  for (const [name, text] of [
    [w.impact, f.impact],
    [w.reproduction, f.reproduction],
    [w.remediation, f.remediation],
  ] as const) {
    if (!text.trim()) continue;
    body.heading(3, name);
    body.add(citedProse(text, shown));
  }
  if (f.references.length > 0) {
    body.heading(3, w.references);
    for (const ref of f.references) body.bullet(run(ref));
  }
  if (f.evidence.length > 0) {
    body.heading(3, w.evidence);
    for (const ref of f.evidence) body.bullet(evidenceLinks([ref]) + run(` · ${ref.title}`));
  }
}

function retest(body: Body, r: ReportRetest, w: ReportWords) {
  body.heading(2, r.findingTitle);
  body.add(
    facts([
      [w.outcome, w.outcomeName(r.outcome)],
      [w.retestDate, w.dateTime(r.at)],
    ]),
  );
  if (r.note.trim()) body.add(prose(r.note));
  for (const [name, items] of [
    [w.before, r.before],
    [w.after, r.after],
  ] as const) {
    if (items.length === 0) continue;
    body.heading(3, name);
    for (const item of items) {
      const hash = item.withheld ? run(w.withheld, { italic: true }) : run("SHA-256 ") + run(item.sha256 || "—", { font: "mono" });
      body.bullet(evidenceLinks([item]) + run(` · ${item.title} · `) + hash);
    }
  }
}

function appendixEntry(body: Body, entry: AppendixEntry, w: ReportWords) {
  body.heading(2, `${entry.ref} · ${entry.title}`, { bookmark: evidenceBookmark(entry.ref) });
  if (entry.withheld) {
    body.add(paragraph(run(w.withheld, { italic: true })));
    return;
  }
  body.add(
    facts([
      [w.source, w.sourceName(entry.source)],
      [w.captured, w.dateTime(entry.capturedAt)],
      ["SHA-256", entry.sha256, paragraph(run(entry.sha256, { font: "mono" }), { style: "TableText" })],
      [w.location, entry.text ? "" : entry.path],
    ]),
  );
  if (entry.text) {
    const lines = linesOf(entry.text.trimEnd());
    // Each line is a paragraph, so Word's own two-line rule cannot help here.
    body.add(...lines.map((line, i) => paragraph(run(line), { style: "Code", keepNext: i < 2 && i < lines.length - 1 })));
  }
  if (entry.truncated) body.add(paragraph(run(w.truncated(entry.text.length), { italic: true }), { style: "Meta" }));
}

function documentBody(model: ReportModel, w: ReportWords): Body {
  const body = new Body();
  cover(body, model, w);

  body.heading(1, w.executiveSummary, { newPage: true });
  body.add(prose(model.summary) || paragraph(run(w.summaryLine(model.findings.length, model.cover.title))));

  scope(body, model, w);
  severitySummary(body, model, w);

  body.heading(1, w.findings);
  if (model.findings.length === 0) body.add(paragraph(run(w.noFindings, { italic: true })));
  else findingsOverview(body, model, w);
  const shown = new Set(model.appendix.map((entry) => entry.ref));
  model.findings.forEach((f, index) => finding(body, f, index, shown, w));

  if (model.retests.length > 0) {
    body.heading(1, w.retests);
    for (const r of model.retests) retest(body, r, w);
  }
  if (model.appendix.length > 0) {
    body.heading(1, w.appendix, { newPage: true });
    if (hasNumberGaps(model)) body.add(paragraph(run(w.numberGaps), { style: "Meta" }));
    for (const entry of model.appendix) appendixEntry(body, entry, w);
  }
  body.add(paragraph(""), paragraph(run(w.footer, { italic: true }), { style: "Meta" }));
  return body;
}

export function buildDocx(model: ReportModel, words: ReportWords = ENGLISH_WORDS, options: DocxOptions): Uint8Array {
  const language = LANGUAGE_TAG.test(options.language) ? options.language : "en-US";
  const title = words.title(model.cover.title);
  const body = documentBody(model, words);

  const documentRels: Relationship[] = [
    { id: "rIdStyles", type: RELATIONSHIP_TYPES.styles, target: "styles.xml" },
    { id: "rIdSettings", type: RELATIONSHIP_TYPES.settings, target: "settings.xml" },
    { id: "rIdFonts", type: RELATIONSHIP_TYPES.fontTable, target: "fontTable.xml" },
    { id: "rIdFooter", type: RELATIONSHIP_TYPES.footer, target: "footer1.xml" },
    ...(body.bullets ? [{ id: "rIdNumbering", type: RELATIONSHIP_TYPES.numbering, target: "numbering.xml" }] : []),
  ];
  const parts: [string, string][] = [
    ["word/document.xml", documentPart(body.toString(), "rIdFooter")],
    ["word/styles.xml", stylesPart(language)],
    ["word/settings.xml", settingsPart()],
    ["word/fontTable.xml", fontTablePart()],
    ...(body.bullets ? ([["word/numbering.xml", numberingPart()]] as [string, string][]) : []),
    ["word/footer1.xml", footerPart(`${title} · ${words.page}`)],
    ["word/_rels/document.xml.rels", relationshipsPart(documentRels)],
    ["docProps/core.xml", corePropertiesPart(title, model.cover.preparedBy || "Qutra Labs", model.cover.generatedAt)],
  ];
  const packageRels = relationshipsPart([
    { id: "rIdDocument", type: RELATIONSHIP_TYPES.officeDocument, target: "word/document.xml" },
    { id: "rIdCore", type: RELATIONSHIP_TYPES.coreProperties, target: "docProps/core.xml" },
  ]);

  const encoder = new TextEncoder();
  return zipStore(
    [
      ["[Content_Types].xml", contentTypesPart(parts.map(([name]) => name))],
      ["_rels/.rels", packageRels],
      ...parts,
    ].map(([name, xml]) => ({ name: name!, data: encoder.encode(xml) })),
    new Date(model.cover.generatedAt),
  );
}
