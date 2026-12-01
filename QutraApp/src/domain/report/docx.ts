import type { Severity } from "@/domain/findings";
import { zipStore } from "@/lib/zipStore";
import { SEVERITY_ORDER, type AppendixEntry, type ReportFinding, type ReportModel, type RetestInput } from "./model";
import { ENGLISH_WORDS, type ReportWords } from "./words";
import {
  contentTypesPart,
  corePropertiesPart,
  documentPart,
  footerPart,
  numberingPart,
  pageBreak,
  paragraph,
  relationshipsPart,
  RELATIONSHIP_TYPES,
  run,
  stylesPart,
  table,
  TEXT_WIDTH,
  type Cell,
  type Relationship,
} from "./wordml";

/* The report model as a Word document: the same sections as the Markdown
   file, in one plain style, packed as a store-only ZIP. */

export interface DocxOptions {
  /** The document's language for spelling and hyphenation ("tr-TR"). */
  language: string;
}

const SEVERITY_FILL: Record<Severity, string> = {
  critical: "F4CCCC",
  high: "FCE4D6",
  medium: "FFF2CC",
  low: "E2EFDA",
  info: "DDEBF7",
};
const HEADER_FILL = "E7ECF2";
const LABEL_WIDTH = 2400;

const LANGUAGE_TAG = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;

const lineParagraphs = (text: string, style?: "Code") =>
  text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => paragraph(run(line), { style }));

/** Prose: one paragraph per line, blank lines dropped. */
const prose = (text: string) =>
  text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => paragraph(run(line)))
    .join("");

const cellText = (text: string, bold = false) => paragraph(run(text, { bold }), { style: "TableText" });

/** A two-column table of labelled facts; rows with no value are left out. */
function facts(rows: readonly [label: string, value: string | Cell][]): string {
  const shown = rows.filter(([, value]) => (typeof value === "string" ? value : value.content));
  if (shown.length === 0) return "";
  return table(
    [LABEL_WIDTH, TEXT_WIDTH - LABEL_WIDTH],
    shown.map(([label, value]) => [
      { content: cellText(label, true), fill: HEADER_FILL },
      typeof value === "string" ? { content: cellText(value) } : value,
    ]),
  );
}

const mono = (text: string): Cell => ({ content: paragraph(run(text, { mono: true }), { style: "TableText" }) });

class Body {
  private readonly out: string[] = [];
  /** Whether any bullet was written, so the numbering part is needed. */
  bullets = false;

  add(...xml: string[]) {
    this.out.push(...xml);
  }
  heading(level: 1 | 2 | 3, text: string) {
    this.out.push(paragraph(run(text), { style: `Heading${level}` }));
  }
  bullet(runs: string) {
    this.bullets = true;
    this.out.push(paragraph(runs, { bullet: true }));
  }
  toString() {
    return this.out.join("");
  }
}

function period(w: ReportWords, start?: number, end?: number): string {
  return [start, end].filter((at): at is number => at !== undefined).map(w.date).join(" – ");
}

function cover(body: Body, model: ReportModel, w: ReportWords) {
  const { cover } = model;
  body.add(paragraph(run(w.title(cover.title)), { style: "Title" }));
  if (cover.client) body.add(paragraph(run(cover.client), { style: "Subtitle" }));
  const meta: [string, string][] = [
    [w.period, period(w, cover.start, cover.end)],
    [w.generated, w.dateTime(cover.generatedAt)],
    [w.preparedBy, cover.preparedBy],
  ];
  for (const [label, value] of meta) {
    if (value) body.add(paragraph(run(`${label}: `, { bold: true }) + run(value), { style: "Meta" }));
  }
  body.add(pageBreak());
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
      [w.testingWindow, period(w, windowStart, windowEnd)],
    ]),
  );
}

function severitySummary(body: Body, model: ReportModel, w: ReportWords) {
  body.heading(1, w.severitySummary);
  const width = Math.floor(TEXT_WIDTH / SEVERITY_ORDER.length);
  const widths = SEVERITY_ORDER.map((_, i) => (i === 0 ? TEXT_WIDTH - width * (SEVERITY_ORDER.length - 1) : width));
  body.add(
    table(
      widths,
      [
        SEVERITY_ORDER.map((s) => ({ content: cellText(w.severityName(s), true), fill: SEVERITY_FILL[s] })),
        SEVERITY_ORDER.map((s) => ({ content: cellText(String(model.severityCounts[s])) })),
      ],
      true,
    ),
  );
}

function findingsOverview(body: Body, model: ReportModel, w: ReportWords) {
  const widths = [TEXT_WIDTH - 3600, 1600, 2000];
  body.add(
    table(
      widths,
      [
        [w.findings, w.severity, w.status].map((label) => ({ content: cellText(label, true), fill: HEADER_FILL })),
        ...model.findings.map((f) => [
          { content: cellText(f.title) },
          { content: cellText(w.severityName(f.severity)), fill: SEVERITY_FILL[f.severity] },
          { content: cellText(w.statusName(f.status)) },
        ]),
      ],
      true,
    ),
  );
}

function finding(body: Body, f: ReportFinding, w: ReportWords) {
  body.heading(2, f.title);
  const cvss = f.cvss ? [f.cvss.score?.toFixed(1), f.cvss.vector].filter(Boolean).join(" · ") : "";
  body.add(
    facts([
      [w.severity, { content: cellText(w.severityName(f.severity)), fill: SEVERITY_FILL[f.severity] }],
      [w.status, w.statusName(f.status)],
      [w.confidence, w.confidenceName(f.confidence)],
      [w.cvss, cvss],
      ["CWE", f.cwe.join(", ")],
      ["CVE", f.cve.join(", ")],
      [w.sourceTool, f.sourceTool],
      [w.targets, f.targets.join(", ")],
      [w.location, f.location],
    ]),
  );
  if (f.description.trim()) body.add(prose(f.description));
  for (const [label, text] of [
    [w.impact, f.impact],
    [w.reproduction, f.reproduction],
    [w.remediation, f.remediation],
  ] as const) {
    if (!text.trim()) continue;
    body.heading(3, label);
    body.add(prose(text));
  }
  if (f.references.length > 0) {
    body.heading(3, w.references);
    for (const ref of f.references) body.bullet(run(ref));
  }
  if (f.evidence.length > 0) {
    body.heading(3, w.evidence);
    for (const ref of f.evidence) body.bullet(run(`${ref.ref} · ${ref.title}`));
  }
}

function retest(body: Body, r: RetestInput, w: ReportWords) {
  body.heading(2, r.findingTitle);
  body.add(
    facts([
      [w.outcome, w.outcomeName(r.outcome)],
      [w.retestDate, w.dateTime(r.at)],
    ]),
  );
  for (const [label, items] of [
    [w.before, r.before],
    [w.after, r.after],
  ] as const) {
    if (items.length === 0) continue;
    body.heading(3, label);
    for (const item of items) {
      body.bullet(run(`${item.title} · SHA-256 `) + run(item.sha256 || "—", { mono: true }));
    }
  }
  if (r.note.trim()) body.add(prose(r.note));
}

function appendixEntry(body: Body, entry: AppendixEntry, w: ReportWords) {
  body.heading(2, `${entry.ref} · ${entry.title}`);
  if (entry.withheld) {
    body.add(paragraph(run(w.withheld, { italic: true })));
    return;
  }
  body.add(
    facts([
      [w.source, entry.source],
      [w.captured, w.dateTime(entry.capturedAt)],
      ["SHA-256", entry.sha256 ? mono(entry.sha256) : ""],
      [w.location, entry.text ? "" : entry.path],
    ]),
  );
  if (entry.text) body.add(paragraph(""), ...lineParagraphs(entry.text, "Code"));
  if (entry.truncated) body.add(paragraph(run(w.truncated(entry.text.length), { italic: true }), { style: "Meta" }));
}

function documentBody(model: ReportModel, w: ReportWords): Body {
  const body = new Body();
  cover(body, model, w);

  body.heading(1, w.executiveSummary);
  body.add(prose(model.summary) || paragraph(run(w.summaryLine(model.findings.length, model.cover.title))));

  scope(body, model, w);
  severitySummary(body, model, w);

  body.heading(1, w.findings);
  if (model.findings.length === 0) body.add(paragraph(run(w.noFindings, { italic: true })));
  else findingsOverview(body, model, w);
  for (const f of model.findings) finding(body, f, w);

  if (model.retests.length > 0) {
    body.heading(1, w.retests);
    for (const r of model.retests) retest(body, r, w);
  }
  if (model.appendix.length > 0) {
    body.add(pageBreak());
    body.heading(1, w.appendix);
    for (const entry of model.appendix) appendixEntry(body, entry, w);
  }
  body.add(paragraph(run(w.footer, { italic: true }), { style: "Meta" }));
  return body;
}

export function buildDocx(model: ReportModel, words: ReportWords = ENGLISH_WORDS, options: DocxOptions): Uint8Array {
  const language = LANGUAGE_TAG.test(options.language) ? options.language : "en-US";
  const title = words.title(model.cover.title);
  const body = documentBody(model, words);

  const documentRels: Relationship[] = [
    { id: "rIdStyles", type: RELATIONSHIP_TYPES.styles, target: "styles.xml" },
    { id: "rIdFooter", type: RELATIONSHIP_TYPES.footer, target: "footer1.xml" },
    ...(body.bullets ? [{ id: "rIdNumbering", type: RELATIONSHIP_TYPES.numbering, target: "numbering.xml" }] : []),
  ];
  const parts: [string, string][] = [
    ["word/document.xml", documentPart(body.toString(), "rIdFooter")],
    ["word/styles.xml", stylesPart(language)],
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
