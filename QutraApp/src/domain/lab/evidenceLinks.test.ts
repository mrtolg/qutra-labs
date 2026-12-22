import { describe, expect, it } from "vitest";
import { EvidenceSchema, FindingSchema, type Evidence, type Finding } from "@/domain/findings";
import {
  UNPROVEN_NOTE,
  evidenceCountByFinding,
  evidenceOf,
  findingsMissingEvidence,
  findingsOf,
  hasEvidence,
  leftUnproven,
  link,
  removeEvidence,
  unionStoredLinks,
  unlink,
} from "./evidenceLinks";

const finding = (id: string, evidenceIds: string[] = [], changes: Partial<Finding> = {}): Finding =>
  FindingSchema.parse({
    id,
    title: id,
    fingerprint: id,
    firstSeen: 1,
    lastSeen: 1,
    evidenceIds,
    createdAt: 1,
    updatedAt: 1,
    ...changes,
  });
const evidence = (id: string, findingId?: string): Evidence =>
  EvidenceSchema.parse({ id, findingId, title: id, capturedAt: 1, createdAt: 1 });

describe("reading links", () => {
  it("reads them from the findings, whatever an evidence row's findingId says", () => {
    const f1 = finding("f1", ["e2", "e1"]);
    const f2 = finding("f2", ["e1"]);
    const rows = [evidence("e1", "f1"), evidence("e2", "f9"), evidence("e3", "f2")];

    expect(evidenceOf(f1, rows).map((e) => e.id)).toEqual(["e2", "e1"]);
    expect(evidenceOf(f2, rows).map((e) => e.id)).toEqual(["e1"]);
    expect(findingsOf("e1", [f1, f2]).map((f) => f.id)).toEqual(["f1", "f2"]);
    expect(findingsOf("e3", [f1, f2])).toEqual([]);
  });

  it("does not count evidence that is gone", () => {
    const f1 = finding("f1", ["gone"]);
    const f2 = finding("f2", ["gone", "e1"]);
    const rows = [evidence("e1")];
    expect(hasEvidence(f1, rows)).toBe(false);
    expect(hasEvidence(f2, rows)).toBe(true);
    expect(evidenceCountByFinding([f1, f2], rows)).toEqual(new Map([["f1", 0], ["f2", 1]]));
    expect(findingsMissingEvidence([f1, f2], rows).map((f) => f.id)).toEqual(["f1"]);
  });
});

describe("link", () => {
  it("lets one piece of evidence support a second finding and leaves the first alone", () => {
    const f1 = finding("f1", ["e1"], { status: "confirmed" });
    const changed = link({ findings: [f1, finding("f2")], evidence: [evidence("e1", "f1")] }, "f2", ["e1"], 9);

    expect(changed.findings).toEqual([{ ...finding("f2", ["e1"]), updatedAt: 9 }]);
    // The first link stays the one written on the row.
    expect(changed.evidence).toEqual([]);
  });

  it("writes the first link on evidence that had none", () => {
    const changed = link({ findings: [finding("f1", ["e1"])], evidence: [evidence("e1"), evidence("e2")] }, "f1", ["e1", "e2"], 9);
    expect(changed.findings[0]!.evidenceIds).toEqual(["e1", "e2"]);
    expect(changed.evidence.map((e) => [e.id, e.findingId])).toEqual([["e1", "f1"], ["e2", "f1"]]);
  });

  it("changes nothing when it is already linked", () => {
    const records = { findings: [finding("f1", ["e1"])], evidence: [evidence("e1", "f1")] };
    expect(link(records, "f1", ["e1"], 9)).toEqual({ findings: [], evidence: [] });
  });

  it("refuses records that are not there", () => {
    const records = { findings: [finding("f1")], evidence: [evidence("e1")] };
    expect(() => link(records, "f2", ["e1"], 9)).toThrow("finding_not_found");
    expect(() => link(records, "f1", ["e2"], 9)).toThrow("evidence_not_found");
  });
});

describe("unlink", () => {
  it("takes it from that finding only, and hands the first link on", () => {
    const records = {
      findings: [finding("f1", ["e1", "e2"]), finding("f2", ["e1"])],
      evidence: [evidence("e1", "f1"), evidence("e2", "f1")],
    };
    const changed = unlink(records, "f1", "e1", 9);
    expect(changed.findings.map((f) => [f.id, f.evidenceIds])).toEqual([["f1", ["e2"]]]);
    expect(changed.evidence.map((e) => [e.id, e.findingId])).toEqual([["e1", "f2"]]);
  });

  it("clears the first link when no finding is left, so a later load cannot bring it back", () => {
    const records = { findings: [finding("f1", ["e1"])], evidence: [evidence("e1", "f1")] };
    const changed = unlink(records, "f1", "e1", 9);
    expect(changed.evidence[0]!.findingId).toBeUndefined();
    expect(unionStoredLinks(changed.findings, changed.evidence)).toEqual(changed.findings);
  });

  it("sends a confirmed finding left without evidence back to new, saying why", () => {
    const records = {
      findings: [finding("f1", ["e1"], { status: "confirmed" })],
      evidence: [evidence("e1", "f1")],
    };
    const [left] = unlink(records, "f1", "e1", 9).findings;
    expect(left).toMatchObject({ status: "new", evidenceIds: [], updatedAt: 9 });
    expect(left!.history.at(-1)).toEqual({ at: 9, from: "confirmed", to: "new", note: UNPROVEN_NOTE });
  });

  it("keeps a confirmed finding that has other evidence", () => {
    const records = {
      findings: [finding("f1", ["e1", "e2"], { status: "confirmed" })],
      evidence: [evidence("e1", "f1"), evidence("e2", "f1")],
    };
    expect(unlink(records, "f1", "e1", 9).findings[0]!.status).toBe("confirmed");
  });
});

describe("removeEvidence", () => {
  it("takes it from every finding it supported", () => {
    const records = {
      findings: [
        finding("f1", ["e1"], { status: "confirmed" }),
        finding("f2", ["e1", "e2"], { status: "confirmed" }),
        finding("f3", ["e2"]),
      ],
      evidence: [evidence("e1", "f1"), evidence("e2", "f2")],
    };
    expect(removeEvidence(records, "e1", 9).map((f) => [f.id, f.evidenceIds, f.status])).toEqual([
      ["f1", [], "new"],
      ["f2", ["e2"], "confirmed"],
    ]);
  });
});

describe("leftUnproven", () => {
  const records = {
    findings: [
      finding("f1", ["e1"], { status: "confirmed" }),
      finding("f2", ["e1"], { status: "confirmed" }),
      finding("f3", ["e1"]),
      finding("f4", ["e1", "e2"], { status: "confirmed" }),
    ],
    evidence: [evidence("e1", "f1"), evidence("e2", "f4")],
  };

  it("names every confirmed finding whose last evidence would go", () => {
    expect(leftUnproven(records, "e1").map((f) => f.id)).toEqual(["f1", "f2"]);
  });

  it("asks about one finding when only its link goes", () => {
    expect(leftUnproven(records, "e1", "f2").map((f) => f.id)).toEqual(["f2"]);
    expect(leftUnproven(records, "e1", "f4")).toEqual([]);
  });
});

describe("unionStoredLinks", () => {
  it("adds the link an older record kept only on the evidence", () => {
    const f1 = finding("f1", ["e2"]);
    const f2 = finding("f2", ["e1"]);
    const loaded = unionStoredLinks([f1, f2], [evidence("e1", "f1"), evidence("e2", "f1"), evidence("e3", "gone")]);
    expect(loaded.map((f) => f.evidenceIds)).toEqual([["e2", "e1"], ["e1"]]);
    // What needed nothing is the same object.
    expect(loaded[1]).toBe(f2);
  });
});
