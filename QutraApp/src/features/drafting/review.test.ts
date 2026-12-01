import { describe, expect, it } from "vitest";
import { EvidenceSchema, FindingSchema } from "@/domain/findings";
import { TargetSchema } from "@/domain/lab";
import { flagKey, packEvidence, type ModelDraft } from "@/domain/drafting";
import { foundElsewhere, knownCvesFor, linkDraftedFinding, removeSentence, targetsFor } from "./review";

const T = 1_700_000_000_000;
const evidence = (id: string, content: string, extra: Record<string, unknown> = {}) =>
  EvidenceSchema.parse({ id, title: id, content, engagementId: "eng", capturedAt: T, createdAt: T, ...extra });
const finding = (id: string, extra: Record<string, unknown> = {}) =>
  FindingSchema.parse({ id, engagementId: "eng", title: id, fingerprint: id, firstSeen: T, lastSeen: T, createdAt: T, updatedAt: T, ...extra });

describe("knownCvesFor", () => {
  it("takes CVE ids from the dependency audit's findings and saved results only", () => {
    const ids = knownCvesFor(
      "eng",
      [
        finding("f1", { sourceTool: "osv-scanner", cve: ["CVE-2021-44228"] }),
        finding("f2", { sourceTool: "nmap", cve: ["CVE-2020-0001"] }),
        finding("f3", { sourceTool: "osv-scanner", cve: ["CVE-2019-0002"], engagementId: "other" }),
      ],
      [
        evidence("e1", "GHSA-1 (cve-2022-22965) Spring4Shell", { source: "builtin:deps" }),
        evidence("e2", "CVE-2018-0003 in a note", { source: "manual" }),
      ],
    );
    expect([...ids].sort()).toEqual(["CVE-2021-44228", "CVE-2022-22965"]);
  });
});

describe("targetsFor", () => {
  it("lists the investigation's targets as entered and normalized, once each", () => {
    const targets = [
      TargetSchema.parse({ id: "t1", engagementId: "eng", raw: "Example.com", normalized: "example.com", createdAt: T, updatedAt: T }),
      TargetSchema.parse({ id: "t2", engagementId: "other", raw: "10.0.0.1", createdAt: T, updatedAt: T }),
    ];
    expect(targetsFor("eng", targets)).toEqual(["Example.com", "example.com"]);
  });
});

const draft: ModelDraft = {
  title: "t",
  severity: "low",
  severityReason: { text: "r", cites: ["E1"] },
  description: [
    { text: "a", cites: [] },
    { text: "b", cites: [] },
    { text: "c", cites: [] },
  ],
  impact: [],
  remediation: [{ text: "x", cites: [] }],
  affected: [],
  cwe: [],
};

describe("removeSentence", () => {
  it("drops the sentence and its checks, and moves the later checks up", () => {
    const checked = new Set([
      flagKey({ field: "description", index: 0, kind: "no_citation" }),
      flagKey({ field: "description", index: 1, kind: "no_citation" }),
      flagKey({ field: "description", index: 2, kind: "not_in_evidence", detail: "1.2.3" }),
      flagKey({ field: "severityReason", kind: "not_in_evidence", detail: "9.9" }),
    ]);
    const next = removeSentence(draft, checked, "description", 1);
    expect(next.draft.description.map((s) => s.text)).toEqual(["a", "c"]);
    expect([...next.checked].sort()).toEqual(
      [
        flagKey({ field: "description", index: 0, kind: "no_citation" }),
        flagKey({ field: "description", index: 1, kind: "not_in_evidence", detail: "1.2.3" }),
        flagKey({ field: "severityReason", kind: "not_in_evidence", detail: "9.9" }),
      ].sort(),
    );
  });
});

describe("foundElsewhere", () => {
  it("names the entries other than the cited ones that hold the fact", () => {
    const pack = packEvidence([
      evidence("a", "Server: nginx"),
      evidence("b", "Server: nginx/1.18.0"),
      evidence("c", "nothing"),
    ]);
    expect(foundElsewhere(pack, "1.18.0", "The host runs nginx 1.18.0.", ["E1"])).toEqual(["E2"]);
    expect(foundElsewhere(pack, "2.0.0", "The host runs 2.0.0.", ["E1"])).toEqual([]);
  });
});

describe("linkDraftedFinding", () => {
  it("links every cited record both ways, taking it from a finding it belonged to", () => {
    const old = finding("old", { evidenceIds: ["e2"] });
    const records = [evidence("e1", "x"), evidence("e2", "y", { findingId: "old" }), evidence("e3", "z")];
    const drafted = finding("new", { evidenceIds: ["e1", "e2"] });
    const next = linkDraftedFinding(drafted, [old], records, T + 1);
    expect(next.evidence.map((e) => [e.id, e.findingId])).toEqual([
      ["e1", "new"],
      ["e2", "new"],
    ]);
    const byId = new Map(next.findings.map((f) => [f.id, f]));
    expect(byId.get("new")?.evidenceIds).toEqual(["e1", "e2"]);
    expect(byId.get("old")?.evidenceIds).toEqual([]);
  });
});
