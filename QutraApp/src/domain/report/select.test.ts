import { describe, expect, it } from "vitest";
import { EvidenceSchema, FindingSchema } from "@/domain/findings";
import { DEFAULT_REPORT_OPTIONS, selectReportFindings } from "./select";

const T = 1_760_000_000_000;
const finding = (id: string, status: string, evidenceIds: string[] = []) =>
  FindingSchema.parse({ id, title: id, fingerprint: `fp-${id}`, status, evidenceIds, firstSeen: T, lastSeen: T, createdAt: T, updatedAt: T });
const evidence = (id: string, findingId: string) =>
  EvidenceSchema.parse({ id, findingId, title: id, capturedAt: T, createdAt: T });

const all = [
  finding("f-1", "confirmed", ["ev-1"]),
  finding("f-2", "new"),
  finding("f-d0", "false_positive", ["ev-d0"]),
  finding("f-d1", "duplicate", ["ev-d1"]),
  finding("f-d2", "out_of_scope", ["ev-d2"]),
];
const rows = ["f-1", "f-d0", "f-d1", "f-d2"].map((id) => evidence(`ev-${id.slice(2)}`, id));
const ids = (list: { id: string }[]) => list.map((f) => f.id);

describe("selectReportFindings", () => {
  it("leaves out drafts and dismissed findings by default", () => {
    const picked = selectReportFindings(all, rows, DEFAULT_REPORT_OPTIONS);
    expect(ids(picked.included)).toEqual(["f-1"]);
    expect(ids(picked.drafts)).toEqual(["f-2"]);
    expect(ids(picked.dismissed)).toEqual(["f-d0", "f-d1", "f-d2"]);
  });

  it("holds every finding one piece of evidence supports, whichever it was linked to first", () => {
    const shared = [finding("f-a", "confirmed", ["ev-s"]), finding("f-b", "confirmed", ["ev-s"])];
    const picked = selectReportFindings(shared, [evidence("ev-s", "f-a")], DEFAULT_REPORT_OPTIONS);
    expect(ids(picked.included)).toEqual(["f-a", "f-b"]);
    expect(picked.drafts).toEqual([]);
  });

  it("does not count a link to evidence that was removed", () => {
    const picked = selectReportFindings([finding("f-a", "confirmed", ["ev-gone"])], [], DEFAULT_REPORT_OPTIONS);
    expect(ids(picked.drafts)).toEqual(["f-a"]);
  });

  it("brings dismissed findings back when asked, but never a draft", () => {
    const picked = selectReportFindings(all, rows, { ...DEFAULT_REPORT_OPTIONS, includeDismissed: true });
    expect(ids(picked.included)).toEqual(["f-1", "f-d0", "f-d1", "f-d2"]);
    expect(ids(picked.drafts)).toEqual(["f-2"]);
  });
});
