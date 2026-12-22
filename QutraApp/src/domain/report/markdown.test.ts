import { describe, expect, it } from "vitest";
import { EvidenceSchema, FindingSchema } from "@/domain/findings";
import { AuthorizationScopeSchema, EngagementSchema } from "@/domain/lab";
import { unionStoredLinks } from "@/domain/lab/evidenceLinks";
import { renderMarkdown } from "./markdown";
import { buildReportModel, type ReportModelInput } from "./model";
import { DEFAULT_REPORT_OPTIONS } from "./select";

const T = 1_700_000_000_000;
const HASH = "ab".repeat(32);

const engagement = EngagementSchema.parse({
  id: "eng-1",
  title: "Training Lab",
  clientLabel: "Example Ltd",
  scopeId: "sc-1",
  createdAt: T,
  updatedAt: T,
});

const openSsh = FindingSchema.parse({
  id: "f-1",
  engagementId: "eng-1",
  title: "Open SSH",
  fingerprint: "fp-1",
  severity: "high",
  status: "confirmed",
  sourceTool: "nmap",
  affectedTargets: ["127.0.0.1"],
  impact: "Exposure of service banner.",
  remediation: "Restrict the service.",
  cvssScore: 5.3,
  cvssVector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N",
  cwe: ["CWE-200"],
  references: ["https://example.org/ssh"],
  evidenceIds: ["ev-1"],
  firstSeen: T,
  lastSeen: T,
  createdAt: T,
  updatedAt: T,
});

const nmap = EvidenceSchema.parse({
  id: "ev-1",
  findingId: "f-1",
  engagementId: "eng-1",
  kind: "output",
  title: "nmap snippet",
  content: "22/tcp open ssh",
  sha256: HASH,
  source: "run:r1",
  capturedAt: T,
  createdAt: T,
});

const render = (input: Partial<ReportModelInput> = {}) =>
  renderMarkdown(
    buildReportModel({
      engagement,
      evidence: [nmap],
      options: { ...DEFAULT_REPORT_OPTIONS, mask: false },
      locationHidden: "[hidden]",
      now: T,
      ...input,
      findings: unionStoredLinks(input.findings ?? [openSsh], input.evidence ?? [nmap]),
    }),
  );

describe("renderMarkdown", () => {
  it("writes the cover, summary, severity counts and finding detail", () => {
    const md = render({ summary: "One high finding.", preparedBy: "A. Tester" });
    expect(md).toMatch(/^# Training Lab — report\n/);
    expect(md).toContain("- **Client:** Example Ltd");
    expect(md).toContain("- **Prepared by:** A. Tester");
    expect(md).toContain("## Executive summary\n\nOne high finding.\n");
    expect(md).toContain("- **high:** 1");
    expect(md).toContain("### Open SSH");
    expect(md).toContain("- **CVSS:** 5.3 · CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N");
    expect(md).toContain("- **CWE:** CWE-200");
    expect(md).toContain("**References**\n\n- https://example.org/ssh");
    expect(md).toContain("Restrict the service.");
  });

  it("writes a line of its own when no summary was written", () => {
    expect(render()).toContain("## Executive summary\n\nFindings in Training Lab: 1.\n");
  });

  it("lists the scope, or says there is none", () => {
    const scope = AuthorizationScopeSchema.parse({
      id: "sc-1",
      engagementId: "eng-1",
      allowedTargets: ["portal.example.com"],
      excludedTargets: ["mail.example.com"],
      authorizationRef: "AUTH-7",
      windowStart: T,
      windowEnd: T + 86_400_000,
      createdAt: T,
      updatedAt: T,
    });
    const md = render({ scope });
    expect(md).toContain("- **Allowed targets:** portal.example.com");
    expect(md).toContain("- **Excluded targets:** mail.example.com");
    expect(md).toContain("- **Authorisation reference:** AUTH-7");
    expect(md).toContain("- **Testing window:** 2023-11-14 – 2023-11-15");
    expect(render()).toContain("_No authorisation scope is recorded for this investigation._");
  });

  it("points each finding at its evidence and prints the full hash in the appendix", () => {
    const md = render();
    expect(md).toContain("**Evidence**\n\n- E1 · nmap snippet");
    expect(md).toContain("### E1 · nmap snippet");
    expect(md).toContain("- **Source:** Program output");
    expect(md).toContain(`- **SHA-256:** ${HASH}`);
    expect(md).toContain("```\n22/tcp open ssh\n```");
  });

  it("explains a gap in the evidence numbers, and only a gap", () => {
    const second = { ...nmap, id: "ev-2", title: "second" };
    const findings = [{ ...openSsh, evidenceIds: ["ev-1", "ev-2"] }];
    const gap = render({ findings, evidence: [{ ...nmap, includeInReport: false }, second] });
    expect(gap).toContain("- E2 · second");
    expect(gap).toContain("A number missing here belongs to evidence that is not part of this report.");
    expect(render({ findings, evidence: [nmap, second] })).not.toContain("A number missing here");
  });

  it("omits evidence marked exclude-from-report", () => {
    const md = render({ evidence: [{ ...nmap, content: "should not appear", includeInReport: false }] });
    expect(md).not.toContain("should not appear");
  });

  it("names sensitive evidence without its content or hash while masking", () => {
    const sensitive = { ...nmap, title: "Location", content: "41.008200, 28.978400", sensitivity: "sensitive" as const };
    const md = render({ evidence: [sensitive], options: DEFAULT_REPORT_OPTIONS });
    expect(md).toContain("### E1 · Location\n\n_content withheld: sensitive_");
    expect(md).not.toContain("41.008200");
    expect(md).not.toContain(HASH);
    expect(render({ evidence: [sensitive] })).toContain("41.008200");
  });

  it("keeps a citation as the reference, never as a link its text could aim", () => {
    const md = render({
      findings: [{ ...openSsh, description: "[E1]: http://a.test\n[E1](http://b.test) Seen. [E1, E12]", impact: "Not [E0] or [x]." }],
    });
    expect(md).toContain("[E1]\\: http://a.test  \n[E1]\\(http://b.test) Seen. [E1, E12]");
    expect(md).toContain("Not \\[E0\\] or \\[x\\].");
    // E12 is cited and not in the report.
    expect(md).toContain("A number missing here belongs to evidence that is not part of this report.");
  });

  it("writes retest results only when there are any", () => {
    expect(render()).not.toContain("## Retest results");
    const md = render({
      evidence: [nmap, { ...nmap, id: "ev-2", title: "nmap again", sha256: "cd".repeat(32) }],
      retests: [
        {
          findingId: "f-1",
          findingTitle: "Open SSH",
          outcome: "partly_fixed",
          at: T,
          note: "Port closed on one host.",
          before: ["ev-1"],
          after: ["ev-2"],
        },
      ],
    });
    expect(md).toContain("## Retest results\n\n### Open SSH\n\n- **Outcome:** Partly fixed\n- **Retested:** 2023-11-14 22:13 UTC");
    expect(md).toContain(`- **Before:** E1 · nmap snippet · SHA-256 ${HASH}`);
    expect(md).toContain(`- **After:** E2 · nmap again · SHA-256 ${"cd".repeat(32)}`);
    expect(md).toContain("Port closed on one host.");
  });
});

/** The report's lines outside fenced code blocks. */
function outsideFences(md: string): string {
  const out: string[] = [];
  let fence: string | null = null;
  for (const line of md.split("\n")) {
    if (fence) {
      if (line === fence) fence = null;
      continue;
    }
    const open = /^(`{3,})$/.exec(line);
    if (open) fence = open[1]!;
    else out.push(line);
  }
  return out.join("\n");
}

describe("tool text in the Markdown report", () => {
  const hostile = "![x](http://e/p.png) <img src=http://e/p.png> [a](http://e)";
  const md = render({
    findings: [
      FindingSchema.parse({
        ...openSsh,
        title: `Bad\n# H ${hostile}`,
        description: `line one\n# not a heading\n- not a list\n1. not a list\n${hostile}`,
        affectedTargets: [hostile],
      }),
    ],
    evidence: [{ ...nmap, title: hostile, content: "before\n```\n![x](http://e/p.png)\n```\nafter" }],
  });
  const outside = outsideFences(md);

  it("adds no image, HTML or link outside a fence", () => {
    expect(outside).not.toMatch(/<img/i);
    expect(outside).not.toMatch(/(^|[^\\])!?\[[^\]]*\]\(/m);
    expect(outside).toContain("&lt;img src=http://e/p.png&gt;");
  });

  it("keeps a title to one heading line", () => {
    expect(md).toMatch(/^### Bad # H !\\\[x\\\]/m);
    expect(md).not.toMatch(/^# H/m);
  });

  it("starts no heading or list from a description line, and keeps its line breaks", () => {
    expect(md).toContain("line one  \n\\# not a heading  \n\\- not a list  \n1\\. not a list  \n");
  });

  it("ends the list before the description", () => {
    expect(md).toMatch(/- \*\*Targets:\*\* [^\n]*\n\nline one {2}\n/);
  });

  it("keeps a fence closed against backticks in the evidence", () => {
    expect(md).toContain("````\nbefore\n```\n![x](http://e/p.png)\n```\nafter\n````");
  });

  const described = (description: string) =>
    outsideFences(render({ findings: [FindingSchema.parse({ ...openSsh, description })] }));

  it("treats a lone CR as a line break, not a way past the escapes", () => {
    const out = described("ok\r# Fake heading\r- x");
    expect(out).not.toMatch(/^# Fake/m);
    expect(out).not.toMatch(/^- x/m);
    expect(out).toContain("\\# Fake heading");
  });

  it("opens no tilde fence, table, emphasis or entity from tool text", () => {
    const out = described("~~~\n| a | b |\n|---|---|\n__proto__ *x* &lt;script&gt;");
    expect(out).toContain("\\~\\~\\~");
    expect(out).toContain("\\| a \\| b \\|");
    expect(out).toContain("\\_\\_proto\\_\\_ \\*x\\* &amp;lt;script&amp;gt;");
  });
});
