import { describe, expect, it } from "vitest";
import { EvidenceSchema, FindingSchema } from "@/domain/findings";
import { AuthorizationScopeSchema, EngagementSchema } from "@/domain/lab";
import { buildReportModel, EVIDENCE_TEXT_CAP, type ReportModelInput, type RetestInput } from "./model";
import { DEFAULT_REPORT_OPTIONS } from "./select";

const T = 1_764_000_000_000;
const HASH_A = "a1".repeat(32);
const HASH_B = "b2".repeat(32);

const engagement = EngagementSchema.parse({
  id: "eng-1",
  title: "Corporate portal",
  clientLabel: "Example Ltd",
  startAt: T - 86_400_000,
  endAt: T,
  scopeId: "sc-1",
  createdAt: T,
  updatedAt: T,
});

const scope = AuthorizationScopeSchema.parse({
  id: "sc-1",
  engagementId: "eng-1",
  allowedTargets: ["portal.example.com", "api.example.com"],
  excludedTargets: ["mail.example.com"],
  authorizationRef: "AUTH-2026-10",
  windowStart: T - 86_400_000,
  windowEnd: T + 86_400_000,
  createdAt: T,
  updatedAt: T,
});

const finding = (id: string, overrides: Record<string, unknown> = {}) =>
  FindingSchema.parse({
    id,
    engagementId: "eng-1",
    title: `Finding ${id}`,
    fingerprint: `fp-${id}`,
    severity: "medium",
    status: "confirmed",
    firstSeen: T,
    lastSeen: T,
    createdAt: T,
    updatedAt: T,
    ...overrides,
  });

const evidence = (id: string, findingId: string, overrides: Record<string, unknown> = {}) =>
  EvidenceSchema.parse({
    id,
    findingId,
    engagementId: "eng-1",
    kind: "output",
    title: `Evidence ${id}`,
    content: `output of ${id}`,
    sha256: HASH_A,
    source: "builtin:http",
    capturedAt: T,
    createdAt: T,
    ...overrides,
  });

const build = (input: Partial<ReportModelInput> = {}) =>
  buildReportModel({
    engagement,
    scope,
    findings: [finding("f1")],
    evidence: [evidence("e1", "f1")],
    options: DEFAULT_REPORT_OPTIONS,
    locationHidden: "[hidden]",
    now: T,
    ...input,
  });

describe("buildReportModel", () => {
  it("puts the investigation, client, dates and author on the cover", () => {
    const model = build({ preparedBy: "A. Tester" });
    expect(model.cover).toEqual({
      title: "Corporate portal",
      client: "Example Ltd",
      start: T - 86_400_000,
      end: T,
      generatedAt: T,
      preparedBy: "A. Tester",
    });
  });

  it("describes the scope from its record, and has none without one", () => {
    expect(build().scope).toEqual({
      allowed: ["portal.example.com", "api.example.com"],
      excluded: ["mail.example.com"],
      authorizationRef: "AUTH-2026-10",
      windowStart: T - 86_400_000,
      windowEnd: T + 86_400_000,
    });
    expect(build({ scope: undefined }).scope).toBeNull();
  });

  it("holds findings that stand, most severe first, then most recently changed", () => {
    const model = build({
      findings: [
        finding("low", { severity: "low" }),
        finding("old-high", { severity: "high", updatedAt: T - 10 }),
        finding("draft", { severity: "critical" }),
        finding("fp", { severity: "critical", status: "false_positive" }),
        finding("new-high", { severity: "high" }),
        finding("elsewhere", { engagementId: "eng-2" }),
      ],
      evidence: ["low", "old-high", "fp", "new-high", "elsewhere"].map((id) => evidence(`e-${id}`, id)),
    });
    expect(model.findings.map((f) => f.id)).toEqual(["new-high", "old-high", "low"]);
    expect(model.omitted).toEqual({ drafts: 1, dismissed: 1 });
    expect(model.severityCounts).toEqual({ critical: 0, high: 2, medium: 0, low: 1, info: 0 });
  });

  it("brings dismissed findings back when asked", () => {
    const model = build({
      findings: [finding("fp", { status: "duplicate" })],
      evidence: [evidence("e1", "fp")],
      options: { ...DEFAULT_REPORT_OPTIONS, includeDismissed: true },
    });
    expect(model.findings.map((f) => f.id)).toEqual(["fp"]);
  });

  it("carries CVSS, CWE, CVE and references only when the finding has them", () => {
    const model = build({
      findings: [
        finding("f1", {
          cvssScore: 7.5,
          cvssVector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N",
          cvssVersion: "3.1",
          cwe: ["CWE-306"],
          cve: ["CVE-2024-0001"],
          references: ["https://owasp.org/Top10/"],
        }),
        finding("f2"),
      ],
      evidence: [evidence("e1", "f1"), evidence("e2", "f2")],
    });
    expect(model.findings[0]).toMatchObject({
      cvss: { score: 7.5, vector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N", version: "3.1" },
      cwe: ["CWE-306"],
      cve: ["CVE-2024-0001"],
      references: ["https://owasp.org/Top10/"],
    });
    expect(model.findings[1]).toMatchObject({ cvss: null, cwe: [], cve: [], references: [] });
  });

  it("lists each finding's evidence by its appendix label, in the order findings cite it", () => {
    const model = build({
      findings: [finding("f-low", { severity: "low" }), finding("f-high", { severity: "high" })],
      evidence: [
        evidence("e-low", "f-low"),
        evidence("e-high-1", "f-high"),
        evidence("e-high-2", "f-high", { includeInReport: false }),
        evidence("e-high-3", "f-high", { sha256: HASH_B }),
      ],
    });
    expect(model.findings[0]!.evidence).toEqual([
      { ref: "A1", title: "Evidence e-high-1" },
      { ref: "A2", title: "Evidence e-high-3" },
    ]);
    expect(model.findings[1]!.evidence).toEqual([{ ref: "A3", title: "Evidence e-low" }]);
    expect(model.appendix.map((entry) => [entry.ref, entry.sha256])).toEqual([
      ["A1", HASH_A],
      ["A2", HASH_B],
      ["A3", HASH_A],
    ]);
  });

  it("keeps the full hash, source and capture time in the appendix, and cuts long text", () => {
    const long = "x".repeat(EVIDENCE_TEXT_CAP + 10);
    const model = build({
      evidence: [
        evidence("e1", "f1", { content: long }),
        evidence("e2", "f1", { kind: "file", content: "", path: "scan.xml", source: "import:nmap" }),
      ],
    });
    expect(model.appendix[0]).toMatchObject({
      sha256: HASH_A,
      source: "builtin:http",
      capturedAt: T,
      withheld: false,
      truncated: true,
    });
    expect(model.appendix[0]!.text).toHaveLength(EVIDENCE_TEXT_CAP);
    expect(model.appendix[1]).toMatchObject({ text: "", path: "scan.xml", truncated: false });
  });

  it("withholds sensitive evidence while masking, and shows it when masking is off", () => {
    const rows = [evidence("e1", "f1", { title: "Location", content: "41.008200, 28.978400", sensitivity: "sensitive" })];
    const masked = build({ evidence: rows });
    expect(masked.appendix[0]).toMatchObject({ withheld: true, sha256: "", text: "" });
    expect(masked.masked.sensitive).toBe(1);

    const open = build({ evidence: rows, options: { ...DEFAULT_REPORT_OPTIONS, mask: false } });
    expect(open.appendix[0]).toMatchObject({ withheld: false, sha256: HASH_A, text: "41.008200, 28.978400" });
  });

  it("masks paths and locations in everything it prints, and counts them", () => {
    const model = build({
      engagement: { ...engagement, title: "Case C:\\Users\\bob\\case" },
      summary: "Seen at 41.008200, 28.978400.",
      findings: [finding("f1", { title: "Dropped C:\\Users\\bob\\x.exe", description: "From /home/bob/y.sh" })],
      evidence: [evidence("e1", "f1", { content: "wrote D:\\work\\out.txt" })],
    });
    expect(model.cover.title).toBe("Case …\\case");
    expect(model.summary).toBe("Seen at [hidden].");
    expect(model.findings[0]).toMatchObject({ title: "Dropped …\\x.exe", description: "From …/y.sh" });
    expect(model.appendix[0]!.text).toBe("wrote …\\out.txt");
    expect(model.masked).toEqual({ locations: 1, paths: 4, sensitive: 0 });
  });

  it("keeps retests of the findings it holds, in finding order, and masks their text", () => {
    const retest = (findingId: string, at: number): RetestInput => ({
      findingId,
      findingTitle: `Finding ${findingId}`,
      outcome: "fixed",
      at,
      note: "Checked from C:\\Users\\bob\\notes",
      before: [{ title: "Before", sha256: HASH_A }],
      after: [{ title: "After", sha256: HASH_B }],
    });
    const model = build({
      findings: [finding("f-low", { severity: "low" }), finding("f-high", { severity: "high" }), finding("draft")],
      evidence: [evidence("e1", "f-low"), evidence("e2", "f-high")],
      retests: [retest("f-low", T), retest("f-high", T + 1), retest("draft", T)],
    });
    expect(model.retests.map((r) => r.findingId)).toEqual(["f-high", "f-low"]);
    expect(model.retests[0]).toMatchObject({
      note: "Checked from …\\notes",
      before: [{ title: "Before", sha256: HASH_A }],
      after: [{ title: "After", sha256: HASH_B }],
    });
    expect(build().retests).toEqual([]);
  });
});
