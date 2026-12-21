import { describe, expect, it } from "vitest";
import { FindingSchema, EvidenceSchema } from "@/domain/findings";
import {
  isDraft,
  statusBlocked,
} from "./findingDraft";
import { withStatus } from "@/domain/lab/findingsOps";

/* A finding without evidence is a draft and cannot be confirmed. */

const finding = FindingSchema.parse({
  id: "fnd_1",
  engagementId: "eng_1",
  title: "Open port",
  severity: "low",
  status: "new",
  fingerprint: "manual:fnd_1",
  firstSeen: 1,
  lastSeen: 1,
  history: [{ at: 1, to: "new" }],
  createdAt: 1,
  updatedAt: 1,
});

const evidence = EvidenceSchema.parse({ id: "ev_1", title: "Output", capturedAt: 1, createdAt: 1 });

describe("the draft rule", () => {
  it("is a draft until it has evidence that exists", () => {
    const proven = { ...finding, evidenceIds: ["ev_1"] };
    expect(isDraft(finding, [evidence])).toBe(true);
    expect(isDraft(proven, [])).toBe(true);
    expect(isDraft(proven, [evidence])).toBe(false);
  });

  it("blocks only confirming a draft", () => {
    expect(statusBlocked("confirmed", true)).toBe(true);
    expect(statusBlocked("false_positive", true)).toBe(false);
    expect(statusBlocked("confirmed", false)).toBe(false);
  });

  it("keeps a status change in the history", () => {
    const next = withStatus(finding, "in_progress", 9);
    expect(next.status).toBe("in_progress");
    expect(next.updatedAt).toBe(9);
    expect(next.history.at(-1)).toEqual({ at: 9, from: "new", to: "in_progress", note: "" });
  });
});

