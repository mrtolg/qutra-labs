import type { CheckTool } from "@/domain/findings";

/* A line diff of a check's output before and after a fix: the longest
   common subsequence of lines, after the lines both sides share at the
   start and the end are set aside. The table it needs grows with the
   product of the two lengths, so past a cap the caller shows both texts
   side by side instead.

   Some lines change on every run whatever the target does (a day count, a
   request id). They are marked, for the panel to dim; they are never left
   out, since a pattern can also match a line that changed for a reason. */

export type DiffOp = "same" | "added" | "removed";

export interface DiffLine {
  op: DiffOp;
  text: string;
  /** Matches a pattern for output that changes on every run. */
  volatile: boolean;
}

export type LineDiff =
  | { kind: "diff"; lines: DiffLine[]; added: number; removed: number }
  | { kind: "too_large"; before: string[]; after: string[] };

/** Cells of the comparison table: about 4 MB, well under a second. */
export const MAX_DIFF_CELLS = 1_000_000;

export interface DiffOptions {
  volatile?: readonly RegExp[];
  maxCells?: number;
}

export function splitLines(text: string): string[] {
  if (text === "") return [];
  return text.replace(/\r\n?/g, "\n").split("\n");
}

export function diffLines(before: string, after: string, options: DiffOptions = {}): LineDiff {
  const a = splitLines(before);
  const b = splitLines(after);
  const patterns = options.volatile ?? [];
  const line = (op: DiffOp, text: string): DiffLine => ({
    op,
    text,
    volatile: patterns.some((pattern) => pattern.test(text)),
  });

  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1;
    endB -= 1;
  }

  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  if (midA.length * midB.length > (options.maxCells ?? MAX_DIFF_CELLS)) {
    return { kind: "too_large", before: a, after: b };
  }

  const lines: DiffLine[] = a.slice(0, start).map((text) => line("same", text));
  lines.push(...middle(midA, midB, line));
  lines.push(...a.slice(endA).map((text) => line("same", text)));
  return {
    kind: "diff",
    lines,
    added: lines.filter((l) => l.op === "added").length,
    removed: lines.filter((l) => l.op === "removed").length,
  };
}

/** The changed middle: `table[i][j]` is the length of the longest common
    subsequence of a[i..] and b[j..], filled from the end so the walk from
    the start can read it forwards. */
function middle(a: string[], b: string[], line: (op: DiffOp, text: string) => DiffLine): DiffLine[] {
  const width = b.length + 1;
  const table = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      table[i * width + j] =
        a[i] === b[j] ? table[(i + 1) * width + j + 1] + 1 : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out.push(line("same", a[i]));
      i += 1;
      j += 1;
    } else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) {
      out.push(line("removed", a[i]));
      i += 1;
    } else {
      out.push(line("added", b[j]));
      j += 1;
    }
  }
  while (i < a.length) out.push(line("removed", a[i++]));
  while (j < b.length) out.push(line("added", b[j++]));
  return out;
}

export type ShownLine = DiffLine | { op: "skip"; count: number };

/** Long runs of unchanged lines folded to a count, keeping `context` lines
    on each side of a change. A run shorter than the fold itself stays. */
export function foldUnchanged(lines: readonly DiffLine[], context = 2): ShownLine[] {
  const shown: ShownLine[] = [];
  let at = 0;
  while (at < lines.length) {
    if (lines[at].op !== "same") {
      shown.push(lines[at]);
      at += 1;
      continue;
    }
    let end = at;
    while (end < lines.length && lines[end].op === "same") end += 1;
    const keepBefore = at === 0 ? 0 : context;
    const keepAfter = end === lines.length ? 0 : context;
    const hidden = end - at - keepBefore - keepAfter;
    if (hidden > 1) {
      shown.push(...lines.slice(at, at + keepBefore));
      shown.push({ op: "skip", count: hidden });
      shown.push(...lines.slice(end - keepAfter, end));
    } else {
      shown.push(...lines.slice(at, end));
    }
    at = end;
  }
  return shown;
}

/** The labels of lines that change on every run, in the reader's language:
    the check's text is written with them. */
export interface VolatileLabels {
  /** TLS: days until the certificate expires. */
  daysLeft?: string;
  /** RDAP: when the registry last updated its database. */
  rdapDatabaseUpdated?: string;
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const labelled = (label: string) => new RegExp(`^\\s*${escape(label)}:`);

const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i;
const REQUEST_ID = /\b(?:x-)?(?:request|correlation|trace|amzn-trace)-id\b/i;
const HTTP_DATE = /\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT\b/;
const ISO_TIME = /\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/;
/** The date and time format exiftool and similar tools print. */
const COLON_TIME = /\b\d{4}:\d{2}:\d{2} \d{2}:\d{2}:\d{2}/;

/** Patterns for lines a check prints differently on every run. File runs
    read a copy whose bytes do not change, so only times the tool stamps
    (access and inode times, the run's own clock) qualify. */
export function volatilePatterns(tool: CheckTool | "file", labels: VolatileLabels = {}): RegExp[] {
  const common = [UUID, REQUEST_ID];
  switch (tool) {
    case "http":
      return [...common, HTTP_DATE];
    case "tls":
      return labels.daysLeft ? [...common, labelled(labels.daysLeft)] : common;
    case "rdap":
      return labels.rdapDatabaseUpdated ? [...common, labelled(labels.rdapDatabaseUpdated)] : common;
    case "file":
      return [...common, ISO_TIME, COLON_TIME];
  }
}
