import { describe, expect, it } from "vitest";
import { EvidenceSchema, type Evidence } from "@/domain/findings";
import { evidenceNumbers, numbersAfterRemoval } from "./evidenceNumbers";

const T = 1_760_000_000_000;

const row = (id: string, over: Partial<Evidence> = {}): Evidence =>
  EvidenceSchema.parse({ id, title: id, engagementId: "eng", capturedAt: T, createdAt: T, ...over });

const numbered = (evidence: Evidence[], lastEvidenceNumber?: number) =>
  Object.fromEntries(evidenceNumbers({ id: "eng", lastEvidenceNumber }, evidence));

describe("evidence numbers", () => {
  it("count an investigation's evidence in the order it was added, whatever the clock said", () => {
    const evidence = [row("a", { capturedAt: T + 10 }), row("x", { engagementId: "other" }), row("b"), row("c")];
    expect(numbered(evidence)).toEqual({ a: 1, b: 2, c: 3 });
  });

  it("give new evidence the next number, never one given before", () => {
    expect(numbered([row("a", { number: 1 }), row("c", { number: 3 }), row("d")], 4)).toEqual({ a: 1, c: 3, d: 5 });
  });

  it("tell apart two records a merged backup brought with one number", () => {
    const evidence = [row("a", { number: 1 }), row("b", { number: 2 }), row("merged", { number: 2 })];
    expect(numbered(evidence)).toEqual({ a: 1, b: 2, merged: 3 });
    expect(numbersAfterRemoval({ id: "eng" }, evidence, "a").evidence).toEqual([{ ...evidence[2], number: 3 }]);
  });
});
