import { describe, expect, it } from "vitest";
import { diffLines, foldUnchanged, splitLines, volatilePatterns, type DiffLine } from "./diff";

const ops = (lines: DiffLine[]) => lines.map((l) => `${l.op === "same" ? " " : l.op === "added" ? "+" : "-"}${l.text}`);

function diffOf(before: string, after: string) {
  const result = diffLines(before, after);
  if (result.kind !== "diff") throw new Error("expected a diff");
  return result;
}

describe("diffLines", () => {
  it("marks every line the same when nothing changed", () => {
    const result = diffOf("a\nb\nc", "a\nb\nc");
    expect(ops(result.lines)).toEqual([" a", " b", " c"]);
    expect(result).toMatchObject({ added: 0, removed: 0 });
  });

  it("shows a changed line as removed then added, in place", () => {
    const result = diffOf("HTTP 200\n[fail] hsts\n[pass] csp", "HTTP 200\n[pass] hsts\n[pass] csp");
    expect(ops(result.lines)).toEqual([" HTTP 200", "-[fail] hsts", "+[pass] hsts", " [pass] csp"]);
    expect(result).toMatchObject({ added: 1, removed: 1 });
  });

  it("keeps the longest run of shared lines between insertions and removals", () => {
    const result = diffOf("a\nb\nc\nd\ne", "a\nc\nd\nx\ne");
    expect(ops(result.lines)).toEqual([" a", "-b", " c", " d", "+x", " e"]);
  });

  it("handles an empty side", () => {
    expect(ops(diffOf("", "one\ntwo").lines)).toEqual(["+one", "+two"]);
    expect(ops(diffOf("one", "").lines)).toEqual(["-one"]);
  });

  it("treats Windows and Unix line ends alike", () => {
    expect(splitLines("a\r\nb\rc\n")).toEqual(["a", "b", "c", ""]);
    expect(diffOf("a\r\nb", "a\nb")).toMatchObject({ added: 0, removed: 0 });
  });

  it("falls back to both texts when the changed part is over the cap", () => {
    const before = ["same", "x1", "x2", "x3", "end"].join("\n");
    const after = ["same", "y1", "y2", "y3", "end"].join("\n");
    const result = diffLines(before, after, { maxCells: 8 });
    expect(result).toEqual({ kind: "too_large", before: splitLines(before), after: splitLines(after) });
    // Shared lines at the ends do not count against the cap.
    expect(diffLines(before, after, { maxCells: 9 }).kind).toBe("diff");
  });

  it("marks lines that match a volatile pattern, changed or not, and keeps them", () => {
    const result = diffOf("Days left: 42\nTLS 1.3", "Days left: 41\nTLS 1.3");
    expect(result.lines.every((l) => !l.volatile)).toBe(true);
    const marked = diffLines("Days left: 42\nTLS 1.3", "Days left: 41\nTLS 1.3", { volatile: [/^Days left:/] });
    if (marked.kind !== "diff") throw new Error("expected a diff");
    expect(marked.lines.map((l) => [l.op, l.volatile])).toEqual([
      ["removed", true],
      ["added", true],
      ["same", false],
    ]);
  });
});

describe("foldUnchanged", () => {
  const same = (text: string): DiffLine => ({ op: "same", text, volatile: false });
  const added = (text: string): DiffLine => ({ op: "added", text, volatile: false });

  it("folds a long unchanged run between changes, keeping context on both sides", () => {
    const lines = [added("+"), ...["1", "2", "3", "4", "5", "6", "7"].map(same), added("++")];
    expect(foldUnchanged(lines, 2)).toEqual([added("+"), same("1"), same("2"), { op: "skip", count: 3 }, same("6"), same("7"), added("++")]);
  });

  it("keeps no context before the first change or after the last", () => {
    const lines = [...["1", "2", "3", "4"].map(same), added("x"), ...["5", "6", "7"].map(same)];
    expect(foldUnchanged(lines, 1)).toEqual([{ op: "skip", count: 3 }, same("4"), added("x"), same("5"), { op: "skip", count: 2 }]);
  });

  it("does not fold a single line: the fold would be as long", () => {
    const lines = [added("a"), same("1"), same("2"), same("3"), added("b")];
    expect(foldUnchanged(lines, 1)).toEqual(lines);
  });
});

describe("volatilePatterns", () => {
  const matches = (patterns: RegExp[], line: string) => patterns.some((p) => p.test(line));

  it("dims the TLS day count and the RDAP database date by their labels", () => {
    const tls = volatilePatterns("tls", { daysLeft: "Kalan gün" });
    expect(matches(tls, "Kalan gün: 41")).toBe(true);
    expect(matches(tls, "Protokol: TLSv1.3")).toBe(false);
    const rdap = volatilePatterns("rdap", { rdapDatabaseUpdated: "Last update of RDAP database" });
    expect(matches(rdap, "Last update of RDAP database: 2026-12-01T10:00:00Z")).toBe(true);
    expect(matches(rdap, "Expiration: 2027-01-01T00:00:00Z")).toBe(false);
  });

  it("dims request ids and HTTP dates, not header values that matter", () => {
    const http = volatilePatterns("http");
    expect(matches(http, "x-request-id = 7f3a")).toBe(true);
    expect(matches(http, "date = Tue, 01 Dec 2026 10:00:00 GMT")).toBe(true);
    expect(matches(http, "[warn] hsts = max-age=86400")).toBe(false);
  });

  it("dims the times a file tool stamps on its output", () => {
    const file = volatilePatterns("file");
    expect(matches(file, "File Access Date/Time : 2026:12:01 10:00:00+01:00")).toBe(true);
    expect(matches(file, "Author : Jane Doe")).toBe(false);
  });
});
