import { describe, expect, it } from "vitest";
import type { Engagement } from "@/domain/lab";
import type { AttentionItem } from "@/features/lab/investigationFacts";
import { groupAttention } from "./attentionRows";

const eng = (id: string) => ({ id, title: id }) as Engagement;

describe("groupAttention", () => {
  it("makes one row per investigation, holding everything that waits in it", () => {
    const a = eng("a");
    const b = eng("b");
    const items: AttentionItem[] = [
      { kind: "findings", tone: "warning", engagement: a, count: 1 },
      { kind: "findings", tone: "warning", engagement: b, count: 1 },
      { kind: "scope", tone: "info", engagement: a, reason: "not_configured" },
    ];
    const rows = groupAttention(items);
    expect(rows.map((r) => [r.key, r.items.length])).toEqual([
      ["a", 2],
      ["b", 1],
    ]);
  });

  it("puts the most urgent row first and gives a row its worst tone", () => {
    const a = eng("a");
    const b = eng("b");
    const rows = groupAttention([
      { kind: "scope", tone: "info", engagement: a, reason: "not_configured" },
      { kind: "blocked", tone: "danger", engagement: b, count: 2 },
      { kind: "findings", tone: "warning", engagement: a, count: 1 },
    ]);
    expect(rows.map((r) => [r.key, r.tone])).toEqual([
      ["b", "danger"],
      ["a", "warning"],
    ]);
  });
});
