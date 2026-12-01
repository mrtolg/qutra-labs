import { describe, expect, it } from "vitest";
import { EvidenceSchema, RetestSchema, type Retest } from "@/domain/findings";
import { latestRetest, retestResults } from "./results";

const T = 1_700_000_000_000;
const HASH_A = "a".repeat(64);
const HASH_B = "b".repeat(64);

const retest = (fields: Partial<Retest> & { id: string; findingId: string; at: number }): Retest =>
  RetestSchema.parse({ engagementId: "eng_1", outcome: "fixed", createdAt: fields.at, ...fields });

const evidence = [
  EvidenceSchema.parse({ id: "ev_before", title: "HTTP · before", sha256: HASH_A, capturedAt: T, createdAt: T }),
  EvidenceSchema.parse({ id: "ev_after", title: "HTTP · after", sha256: HASH_B, sensitivity: "sensitive", capturedAt: T, createdAt: T }),
  EvidenceSchema.parse({ id: "ev_private", title: "Not for the client", sha256: HASH_B, includeInReport: false, capturedAt: T, createdAt: T }),
  EvidenceSchema.parse({ id: "ev_link", title: "Ticket", kind: "link", capturedAt: T, createdAt: T }),
];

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
  it("gives each retested finding's latest result with full evidence hashes, in the findings' order", () => {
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
      evidence,
    );
    expect(results).toEqual([
      { findingId: "f2", findingTitle: "CORS reflects origin", retestId: "r3", outcome: "partly_fixed", at: T + 5, note: "", before: [], after: [] },
      {
        findingId: "f1",
        findingTitle: "Short HSTS max-age",
        retestId: "r2",
        outcome: "fixed",
        at: T + 10,
        note: "HSTS now has a year.",
        before: [{ id: "ev_before", title: "HTTP · before", sha256: HASH_A, sensitive: false }],
        after: [{ id: "ev_after", title: "HTTP · after", sha256: HASH_B, sensitive: true }],
      },
    ]);
  });

  it("says when a referenced piece of evidence no longer exists", () => {
    const [result] = retestResults([{ id: "f1", title: "x" }], [retest({ id: "r", findingId: "f1", at: T, before: ["ev_gone"] })], evidence);
    expect(result.before).toEqual([{ id: "ev_gone", title: "ev_gone", sha256: "", sensitive: false }]);
  });

  it("leaves out evidence the tester keeps out of the report", () => {
    const [result] = retestResults(
      [{ id: "f1", title: "x" }],
      [retest({ id: "r", findingId: "f1", at: T, before: ["ev_private", "ev_link"], after: ["ev_private"] })],
      evidence,
    );
    expect(result.before.map((item) => item.id)).toEqual(["ev_link"]);
    expect(result.after).toEqual([]);
  });

  it("leaves out retests of findings not asked for", () => {
    expect(retestResults([], [retest({ id: "r", findingId: "f1", at: T })], evidence)).toEqual([]);
  });
});
