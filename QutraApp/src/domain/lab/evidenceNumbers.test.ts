import { describe, expect, it } from "vitest";
import { EvidenceSchema, type Evidence } from "@/domain/findings";
import { EngagementSchema, type Engagement } from "@/domain/lab";
import { evidenceNumbers, mergeEvidence, numbersAfterRemoval, splitCitations } from "./evidenceNumbers";

const T = 1_760_000_000_000;

const row = (id: string, over: Partial<Evidence> = {}): Evidence =>
  EvidenceSchema.parse({ id, title: id, engagementId: "eng", capturedAt: T, createdAt: T, ...over });
const engagement = (over: Partial<Engagement> = {}): Engagement =>
  EngagementSchema.parse({ id: "eng", title: "Portal", createdAt: T, updatedAt: T, ...over });

const numbered = (eng: Engagement, evidence: Evidence[]) => Object.fromEntries(evidenceNumbers(eng, evidence));

/** Apply a removal the way the store does. */
function without(eng: Engagement, evidence: Evidence[], id: string) {
  const change = numbersAfterRemoval(eng, evidence, id);
  const kept = new Map(change.evidence.map((e) => [e.id, e]));
  return {
    eng: { ...eng, lastEvidenceNumber: change.lastEvidenceNumber },
    evidence: evidence.filter((e) => e.id !== id).map((e) => kept.get(e.id) ?? e),
  };
}

describe("evidence numbers", () => {
  it("are never shared: of two records with one stored number, the first keeps it", () => {
    const evidence = [row("a", { number: 1 }), row("b", { number: 2 }), row("c", { number: 2 }), row("d")];
    expect(numbered(engagement(), evidence)).toEqual({ a: 1, b: 2, c: 3, d: 4 });
  });

  it("count an investigation's evidence in the order it was added", () => {
    const evidence = [row("a"), row("x", { engagementId: "other" }), row("b"), row("c")];
    expect(numbered(engagement(), evidence)).toEqual({ a: 1, b: 2, c: 3 });
    expect(numbered(engagement({ id: "other" }), evidence)).toEqual({ x: 1 });
  });

  it("follow the order of the records, not the clock, so a clock set back moves nothing", () => {
    const evidence = [row("a", { capturedAt: T + 10 }), row("b", { capturedAt: T })];
    expect(numbered(engagement(), evidence)).toEqual({ a: 1, b: 2 });
  });

  it("leave a gap where evidence was removed: nothing else is renumbered", () => {
    const after = without(engagement(), [row("a"), row("b"), row("c")], "b");
    expect(numbered(after.eng, after.evidence)).toEqual({ a: 1, c: 3 });
  });

  it("never give a removed number to new evidence, even the last one", () => {
    const after = without(engagement(), [row("a"), row("b"), row("c")], "c");
    expect(numbered(after.eng, [...after.evidence, row("d")])).toEqual({ a: 1, b: 2, d: 4 });
  });

  it("hold through several removals and additions", () => {
    let state = without(engagement(), [row("a"), row("b"), row("c")], "a");
    state = { ...state, evidence: [...state.evidence, row("d"), row("e")] };
    state = without(state.eng, state.evidence, "e");
    state = without(state.eng, state.evidence, "b");
    expect(numbered(state.eng, [...state.evidence, row("f")])).toEqual({ c: 3, d: 4, f: 6 });
  });

  it("only writes the rows of the investigation whose numbers were not stored yet", () => {
    const evidence = [row("a", { number: 1 }), row("b"), row("c"), row("x", { engagementId: "other" })];
    const change = numbersAfterRemoval(engagement(), evidence, "b");
    expect(change.evidence.map((e) => [e.id, e.number])).toEqual([["c", 3]]);
    expect(change.lastEvidenceNumber).toBe(3);
  });
});

describe("citations in a finding's text", () => {
  it("are the evidence tags in square brackets", () => {
    expect(splitCitations("Answers 200. [E1] The list opens. [E3, E12]")).toEqual([
      "Answers 200. ",
      { numbers: [1] },
      " The list opens. ",
      { numbers: [3, 12] },
    ]);
  });

  it("leave other brackets alone", () => {
    const text = "GET /a[E] [1] [Example] [E0]";
    expect(splitCitations(text)).toEqual([text]);
    expect(splitCitations("")).toEqual([]);
  });
});

describe("a merged backup", () => {
  const merge = (
    here: { engagements: Engagement[]; evidence: Evidence[] },
    backup: { engagements: Engagement[]; evidence: Evidence[] },
  ) => {
    const merged = mergeEvidence(here, backup);
    return { ...merged, numbers: numbered(merged.engagements[0]!, merged.evidence) };
  };

  it("leaves the numbers here as they are and gives clashing records new ones", () => {
    const here = { engagements: [engagement()], evidence: [row("a"), row("b")] };
    const backup = { engagements: [engagement()], evidence: [row("a"), row("z"), row("y", { number: 7 })] };
    expect(merge(here, backup).numbers).toEqual({ a: 1, b: 2, y: 7, z: 9 });
  });

  it("does not give out a number either side has used up", () => {
    const here = { engagements: [engagement({ lastEvidenceNumber: 9 })], evidence: [row("a", { number: 1 })] };
    const backup = { engagements: [engagement({ lastEvidenceNumber: 4 })], evidence: [row("z", { number: 1 })] };
    const merged = merge(here, backup);
    expect(merged.numbers).toEqual({ a: 1, z: 10 });
    expect(merged.engagements[0]!.lastEvidenceNumber).toBe(10);
  });

  it("takes the backup's version of a record, under its number here", () => {
    const here = { engagements: [engagement()], evidence: [row("a"), row("b")] };
    const backup = { engagements: [engagement()], evidence: [row("b", { title: "newer" })] };
    const merged = merge(here, backup);
    expect(merged.numbers).toEqual({ a: 1, b: 2 });
    expect(merged.evidence.map((e) => e.title)).toEqual(["a", "newer"]);
  });
});
