import { describe, expect, it } from "vitest";
import { RetestSchema, type Retest } from "@/domain/findings";
import { latestRetest, retestResults } from "./results";

const T = 1_700_000_000_000;

const retest = (fields: Partial<Retest> & { id: string; findingId: string; at: number }): Retest =>
  RetestSchema.parse({ engagementId: "eng_1", outcome: "fixed", createdAt: fields.at, ...fields });

describe("latestRetest", () => {
  it("is the finding's most recent retest", () => {
    const retests = [
      retest({ id: "r1", findingId: "f1", at: T }),
      retest({ id: "r2", findingId: "f1", at: T + 10 }),
      retest({ id: "r3", findingId: "f2", at: T + 20 }),
    ];
    expect(latestRetest("f1", retests)?.id).toBe("r2");
    expect(latestRetest("f3", retests)).toBeUndefined();
  });
});

describe("retestResults", () => {
  it("gives each retested finding's latest result in the findings' order", () => {
    const retests = [
      retest({ id: "r1", findingId: "f1", at: T, outcome: "not_fixed" }),
      retest({ id: "r2", findingId: "f1", at: T + 10, outcome: "fixed", note: "HSTS now has a year.", before: ["ev_before"], after: ["ev_after"] }),
      retest({ id: "r3", findingId: "f2", at: T + 5, outcome: "partly_fixed" }),
    ];
    const results = retestResults(
      [
        { id: "f2", title: "CORS reflects origin" },
        { id: "f3", title: "Never retested" },
        { id: "f1", title: "Short HSTS max-age" },
      ],
      retests,
    );
    expect(results).toEqual([
      { findingId: "f2", findingTitle: "CORS reflects origin", outcome: "partly_fixed", at: T + 5, note: "", before: [], after: [] },
      {
        findingId: "f1",
        findingTitle: "Short HSTS max-age",
        outcome: "fixed",
        at: T + 10,
        note: "HSTS now has a year.",
        before: ["ev_before"],
        after: ["ev_after"],
      },
    ]);
  });

  it("leaves out retests of findings not asked for", () => {
    expect(retestResults([], [retest({ id: "r", findingId: "f1", at: T })])).toEqual([]);
  });
});
