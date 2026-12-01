import { describe, expect, it } from "vitest";
import { EvidenceSchema, type Evidence } from "@/domain/findings";
import { packEvidence, packText } from "./pack";

const T = 1_700_000_000_000;

function evidence(id: string, content: string, extra: Partial<Evidence> = {}): Evidence {
  return EvidenceSchema.parse({ id, title: `Evidence ${id}`, content, capturedAt: T, createdAt: T, ...extra });
}

describe("packEvidence", () => {
  it("labels entries E1, E2 ... in the order given", () => {
    const pack = packEvidence([evidence("b", "second"), evidence("a", "first")]);
    expect(pack.entries.map((e) => [e.label, e.evidenceId, e.text])).toEqual([
      ["E1", "b", "second"],
      ["E2", "a", "first"],
    ]);
    expect(pack.omitted).toBe(0);
  });

  it("keeps short texts whole and gives their unused share to a long one", () => {
    const long = "x".repeat(5_000);
    const pack = packEvidence([evidence("a", "short"), evidence("b", long)], 4_000);
    expect(pack.entries[0]).toMatchObject({ text: "short", truncated: false });
    expect(pack.entries[1].truncated).toBe(true);
    expect(pack.entries[1].text.length).toBeLessThanOrEqual(4_000 - "short".length);
    expect(pack.entries[1].text.length).toBeGreaterThan(3_900);
  });

  it("keeps the head and the tail of a long text with a marker between them", () => {
    const content = `HEAD-${"m".repeat(10_000)}-TAIL`;
    const [entry] = packEvidence([evidence("a", content)], 1_000).entries;
    expect(entry.text.startsWith("HEAD-")).toBe(true);
    expect(entry.text.endsWith("-TAIL")).toBe(true);
    const omitted = content.length - entry.text.replace(/\n\[… \d+ characters omitted …\]\n/, "").length;
    expect(entry.text).toContain(`[… ${omitted} characters omitted …]`);
    expect(entry.fullText).toBe(content);
  });

  it("never sends more than the budget, however many entries there are", () => {
    const items = Array.from({ length: 7 }, (_, i) => evidence(`e${i}`, "y".repeat(1_000 + i * 900)));
    const pack = packEvidence(items, 3_000);
    const sent = pack.entries.reduce((sum, e) => sum + e.text.length, 0);
    expect(sent).toBeLessThanOrEqual(3_000);
    expect(pack.entries.every((e) => e.truncated)).toBe(true);
  });

  it("leaves sensitive evidence out unless the caller includes it, and counts it", () => {
    const items = [evidence("a", "public"), evidence("s", "token=abc", { sensitivity: "sensitive" })];
    const without = packEvidence(items);
    expect(without.entries.map((e) => e.evidenceId)).toEqual(["a"]);
    expect(without.omitted).toBe(1);
    const withSensitive = packEvidence(items, 16_000, { includeSensitive: true });
    expect(withSensitive.entries.map((e) => e.label)).toEqual(["E1", "E2"]);
    expect(withSensitive.omitted).toBe(0);
  });
});

describe("packText", () => {
  it("joins titles and full texts so ranking sees what the evidence says", () => {
    const pack = packEvidence([evidence("a", "Apache/2.4.49 path traversal")]);
    expect(packText(pack)).toContain("Evidence a");
    expect(packText(pack)).toContain("path traversal");
  });
});
