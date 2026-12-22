import { SEVERITY_ORDER, type AppendixEntry, type ReportFinding, type ReportModel, type ReportRetest } from "./model";
import { cvssText, ENGLISH_WORDS, hasNumberGaps, periodText, type ReportWords } from "./words";

/* The report model as Markdown. */

/** Text with its line endings as one LF (a lone CR ends a line too). */
function lines(text: string): string {
  return text.replace(/\r\n?/g, "\n").trim();
}

/* Text from tools and people goes into the report as text: a scan's output
   must not add an image a viewer would fetch, HTML, a link, a heading, a
   table or emphasis, or close a code block early. Markdown's marks are
   backslash-escaped, and &, < and > become entities, so the viewer shows
   exactly the characters the tool wrote. */
function escapeMarkup(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/[\\`[\]*_~|]/g, (c) => `\\${c}`);
}

/** One-line text: line breaks and runs of spaces become one space. */
function inline(text: string): string {
  return escapeMarkup(text.replace(/\s+/g, " ").trim());
}

/** Multi-line text: no line starts a heading, list, quote or rule, and each
    line break stays a line break (two trailing spaces), so steps and
    command lines keep their shape. */
function block(text: string): string {
  return lines(text)
    .split("\n")
    .map((line) =>
      escapeMarkup(line)
        .replace(/^(\s*)([-+=#])/, "$1\\$2")
        .replace(/^(\s*\d+)([.)])/, "$1\\$2"),
    )
    .join("  \n");
}

/** A finding's text, its citations left as "[E3]", the way the appendix
    names the evidence. A "(" or ":" right after one is escaped: it would
    make the citation a link. */
function cited(text: string): string {
  return block(text).replace(
    /\\\[(E[1-9]\d*(?:\s*,\s*E[1-9]\d*)*)\\\]([(:]?)/g,
    (_match, refs: string, next: string) => `[${refs}]${next && `\\${next}`}`,
  );
}

/** A fenced block its content cannot close: the fence is one backtick
    longer than the longest run inside. */
function fence(content: string): string {
  const longest = Math.max(0, ...(content.match(/`+/g) ?? []).map((run) => run.length));
  const ticks = "`".repeat(Math.max(3, longest + 1));
  return `${ticks}\n${content}\n${ticks}`;
}

/** A bold-labelled list line, or nothing when the value is empty. */
const item = (label: string, value: string) => (value ? [`- **${label}:** ${value}`] : []);

function cover(model: ReportModel, w: ReportWords): string[] {
  const { cover } = model;
  const facts = [
    ...item(w.client, inline(cover.client)),
    ...item(w.period, periodText(w, cover.start, cover.end)),
    ...item(w.generated, w.dateTime(cover.generatedAt)),
    ...item(w.preparedBy, inline(cover.preparedBy)),
  ];
  return [`# ${inline(w.title(cover.title))}`, "", ...facts, ""];
}

function scope(model: ReportModel, w: ReportWords): string[] {
  const out = [`## ${w.scope}`, ""];
  if (!model.scope) return [...out, `_${w.noScope}_`, ""];
  const { allowed, excluded, authorizationRef, windowStart, windowEnd } = model.scope;
  return [
    ...out,
    ...item(w.allowedTargets, allowed.map(inline).join(", ")),
    ...item(w.excludedTargets, excluded.map(inline).join(", ")),
    ...item(w.authorizationRef, inline(authorizationRef)),
    ...item(w.testingWindow, periodText(w, windowStart, windowEnd)),
    "",
  ];
}

function section(label: string, text: string): string[] {
  return text.trim() ? [`**${label}**`, "", cited(text), ""] : [];
}

function finding(f: ReportFinding, w: ReportWords): string[] {
  // The blank line after the list matters: without it the description
  // would continue the last list item.
  const out = [
    `### ${inline(f.title)}`,
    "",
    ...item(w.severity, w.severityName(f.severity)),
    ...item(w.status, w.statusName(f.status)),
    ...item(w.confidence, w.confidenceName(f.confidence)),
    ...item(w.cvss, inline(cvssText(f.cvss))),
    ...item("CWE", f.cwe.map(inline).join(", ")),
    ...item("CVE", f.cve.map(inline).join(", ")),
    ...item(w.sourceTool, inline(f.sourceTool)),
    ...item(w.targets, f.targets.map(inline).join(", ")),
    ...item(w.location, inline(f.location)),
    "",
  ];
  if (f.description.trim()) out.push(cited(f.description), "");
  out.push(
    ...section(w.impact, f.impact),
    ...section(w.reproduction, f.reproduction),
    ...section(w.remediation, f.remediation),
  );
  if (f.references.length > 0) {
    out.push(`**${w.references}**`, "", ...f.references.map((ref) => `- ${inline(ref)}`), "");
  }
  if (f.evidence.length > 0) {
    out.push(`**${w.evidence}**`, "", ...f.evidence.map((ref) => `- ${ref.ref} · ${inline(ref.title)}`), "");
  }
  return out;
}

const hashed = (items: ReportRetest["before"], w: ReportWords) =>
  items
    .map((e) => [e.ref, inline(e.title), e.withheld ? w.withheld : `SHA-256 ${e.sha256 || "—"}`].join(" · "))
    .join("; ");

function retest(r: ReportRetest, w: ReportWords): string[] {
  return [
    `### ${inline(r.findingTitle)}`,
    "",
    ...item(w.outcome, w.outcomeName(r.outcome)),
    ...item(w.retestDate, w.dateTime(r.at)),
    ...item(w.before, hashed(r.before, w)),
    ...item(w.after, hashed(r.after, w)),
    "",
    ...(r.note.trim() ? [block(r.note), ""] : []),
  ];
}

function appendixEntry(entry: AppendixEntry, w: ReportWords): string[] {
  const head = [`### ${entry.ref} · ${inline(entry.title)}`, ""];
  if (entry.withheld) return [...head, `_${w.withheld}_`, ""];
  const out = [
    ...head,
    ...item(w.source, inline(w.sourceName(entry.source))),
    ...item(w.captured, w.dateTime(entry.capturedAt)),
    ...item("SHA-256", entry.sha256),
    ...item(w.location, entry.text ? "" : inline(entry.path)),
    "",
  ];
  if (entry.text) out.push(fence(lines(entry.text)), "");
  if (entry.truncated) out.push(`_${w.truncated(entry.text.length)}_`, "");
  return out;
}

export function renderMarkdown(model: ReportModel, w: ReportWords = ENGLISH_WORDS): string {
  const out = [
    ...cover(model, w),
    `## ${w.executiveSummary}`,
    "",
    block(model.summary) || w.summaryLine(model.findings.length, inline(model.cover.title)),
    "",
    ...scope(model, w),
    `## ${w.severitySummary}`,
    "",
    ...SEVERITY_ORDER.map((severity) => `- **${w.severityName(severity)}:** ${model.severityCounts[severity]}`),
    "",
    `## ${w.findings}`,
    "",
  ];
  if (model.findings.length === 0) out.push(`_${w.noFindings}_`, "");
  for (const f of model.findings) out.push(...finding(f, w));

  if (model.retests.length > 0) {
    out.push(`## ${w.retests}`, "");
    for (const r of model.retests) out.push(...retest(r, w));
  }
  if (model.appendix.length > 0) {
    out.push(`## ${w.appendix}`, "");
    if (hasNumberGaps(model)) out.push(`_${w.numberGaps}_`, "");
    for (const entry of model.appendix) out.push(...appendixEntry(entry, w));
  }
  out.push("---", "", `_${w.footer}_`, "");
  return out.join("\n");
}
