import { describe, expect, it } from "vitest";
import { EvidenceSchema, FindingSchema } from "@/domain/findings";
import { canAccept, DraftBlockedError, draftToFinding, type AcceptContext } from "./accept";
import { flagKey, reviewDraft, type ReviewContext } from "./guard";
import { packEvidence } from "./pack";
import type { ModelDraft } from "./schema";

const T = 1_700_000_000_000;

const pack = packEvidence(
  [
    ["ev-nmap", "nmap -sV 10.0.5.12", "8080/tcp open http Apache httpd 2.4.49"],
    ["ev-osv", "dependency audit", "CVE-2021-41773 affects httpd 2.4.49"],
    ["ev-unused", "notes", "nothing cited here"],
  ].map(([id, title, content]) => EvidenceSchema.parse({ id, title, content, capturedAt: T, createdAt: T })),
);

const review: ReviewContext = { knownCves: new Set(), allowedCwe: new Set(["CWE-22"]), targets: ["10.0.5.12"] };

const draft: ModelDraft = {
  title: "Apache 2.4.49 path traversal",
  severity: "critical",
  severityReason: { text: "CVE-2021-41773 is remotely exploitable.", cites: ["E2"] },
  description: [
    { text: "Port 8080 serves Apache httpd 2.4.49.", cites: ["E1"] },
    { text: "That release is affected by CVE-2021-41773.", cites: ["E2", "E1"] },
  ],
  impact: [{ text: "An attacker can read files outside the web root.", cites: ["E2"] }],
  remediation: [
    { text: "Upgrade Apache httpd.", cites: [] },
    { text: "Restrict access to port 8080.", cites: ["E1"] },
  ],
  affected: ["10.0.5.12:8080"],
  cwe: ["CWE-22"],
};

const ctx: AcceptContext = {
  id: "fnd_1",
  engagementId: "eng_1",
  now: T + 5_000,
  model: "qwen2.5:14b",
  draftedAt: T,
  edited: false,
};

describe("draftToFinding", () => {
  it("builds a manual finding from the reviewed draft, with every cited evidence id", () => {
    const reviewed = reviewDraft(draft, pack, review);
    expect(canAccept(reviewed)).toBe(true);
    const finding = draftToFinding(reviewed, pack, ctx);

    expect(FindingSchema.parse(finding)).toEqual(finding);
    expect(finding).toMatchObject({
      id: "fnd_1",
      engagementId: "eng_1",
      title: "Apache 2.4.49 path traversal",
      severity: "critical",
      status: "new",
      fingerprint: "manual:fnd_1",
      description: "Port 8080 serves Apache httpd 2.4.49. That release is affected by CVE-2021-41773.",
      impact: "An attacker can read files outside the web root.",
      remediation: "Upgrade Apache httpd.\nRestrict access to port 8080.",
      affectedTargets: ["10.0.5.12:8080"],
      cwe: ["CWE-22"],
      cve: ["CVE-2021-41773"],
      evidenceIds: ["ev-nmap", "ev-osv"],
      createdAt: T + 5_000,
    });
  });

  it("records where the text came from", () => {
    const finding = draftToFinding(reviewDraft(draft, pack, review), pack, { ...ctx, edited: true });
    expect(finding.provenance).toEqual({
      kind: "model_draft",
      model: "qwen2.5:14b",
      draftedAt: T,
      flagsResolved: 0,
      edited: true,
    });
  });

  it("refuses a draft with blocking flags", () => {
    const unsupported = { ...draft, impact: [{ text: "Port 9090 is open too.", cites: ["E1"] }] };
    const reviewed = reviewDraft(unsupported, pack, review);
    expect(reviewed.blocking).toBe(1);
    expect(canAccept(reviewed)).toBe(false);
    expect(() => draftToFinding(reviewed, pack, ctx)).toThrow(DraftBlockedError);
  });

  it("accepts it once the tester marks the flag checked, and counts that", () => {
    const unsupported = { ...draft, impact: [{ text: "Port 9090 is open too.", cites: ["E1"] }] };
    const [flag] = reviewDraft(unsupported, pack, review).flags.filter((f) => f.kind === "not_in_evidence");
    const reviewed = reviewDraft(unsupported, pack, { ...review, checked: new Set([flagKey(flag)]) });
    expect(draftToFinding(reviewed, pack, ctx).provenance?.flagsResolved).toBe(1);
  });

  it("leaves rejected identifiers out of the record", () => {
    const reviewed = reviewDraft(
      { ...draft, cwe: ["CWE-22", "CWE-79"], affected: ["10.0.5.12:8080", "10.9.9.9"] },
      pack,
      review,
    );
    const checked = new Set(reviewed.flags.map(flagKey));
    const resolved = reviewDraft(reviewed.draft, pack, { ...review, checked });
    const finding = draftToFinding(resolved, pack, ctx);
    // Marking advice as checked resolves nothing that blocked.
    expect(finding.provenance?.flagsResolved).toBe(0);
    expect(finding.cwe).toEqual(["CWE-22"]);
    expect(finding.affectedTargets).toEqual(["10.0.5.12:8080"]);
  });
});

describe("FindingSchema", () => {
  it("still reads a finding saved before provenance existed", () => {
    const old = FindingSchema.parse({
      id: "f",
      title: "Old",
      fingerprint: "fp",
      firstSeen: T,
      lastSeen: T,
      createdAt: T,
      updatedAt: T,
    });
    expect(old.provenance).toBeUndefined();
  });
});
