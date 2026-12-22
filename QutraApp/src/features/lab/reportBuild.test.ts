import { describe, expect, it } from "vitest";
import { EngagementSchema } from "@/domain/lab";
import { EvidenceSchema, FindingSchema } from "@/domain/findings";
import { DEFAULT_REPORT_OPTIONS } from "@/domain/report/select";
import { ensureDeferredCopy, ensureLocaleLoaded, translate, type MessageKey } from "@/lib/i18n";
import { buildEngagementReport, reportWords } from "./reportBuild";

/* The report as the Rapor view builds it. */

const T = 1_760_000_000_000;

const engagement = EngagementSchema.parse({
  id: "eng-1",
  title: "Home Lab",
  purpose: "training_lab",
  status: "active",
  scopeId: "sc-1",
  createdAt: T,
  updatedAt: T,
});

const finding = FindingSchema.parse({
  id: "f-1",
  engagementId: "eng-1",
  title: "Open SSH",
  fingerprint: "fp-1",
  severity: "high",
  status: "confirmed",
  confidence: "high",
  impact: "Banner exposure.",
  evidenceIds: ["ev-1"],
  firstSeen: T,
  lastSeen: T,
  createdAt: T,
  updatedAt: T,
});

const evidence = EvidenceSchema.parse({
  id: "ev-1",
  findingId: "f-1",
  engagementId: "eng-1",
  kind: "output",
  title: "nmap",
  content: "22/tcp open ssh",
  capturedAt: T,
  createdAt: T,
});

describe("report words", () => {
  it("writes the headings and labels in the app's language", async () => {
    await Promise.all([ensureLocaleLoaded("tr"), ensureDeferredCopy("tr")]);
    const t = (key: MessageKey, params?: Record<string, string | number>) => translate("tr", key, params);
    const { markdown } = buildEngagementReport({
      engagement,
      findings: [finding],
      evidence: [evidence],
      retests: [],
      options: DEFAULT_REPORT_OPTIONS,
      words: reportWords(t, "tr"),
      now: T,
    });
    expect(markdown).toContain("# Home Lab — inceleme raporu");
    expect(markdown).toContain("## Yönetici özeti");
    expect(markdown).toContain("Home Lab incelemesinde 1 bulgu var.");
    expect(markdown).toContain("- **Yüksek:** 1");
    expect(markdown).toContain("- **Önem:** Yüksek");
    expect(markdown).toContain("- **Durum:** Teyit edildi");
    expect(markdown).toContain("- **Güven:** Yüksek");
    expect(markdown).toContain("**Etki**");
    expect(markdown).toContain("**Kanıtlar**");
    expect(markdown).toContain("## Kapsam");
    expect(markdown).toContain("## Ek: kanıtlar");
    expect(markdown).toContain("Ekim 2025");
    expect(markdown).not.toMatch(/Severity|Status|Findings|Evidence|Generated|Scope|Appendix/);
  });
});

describe("the Rapor view's report", () => {
  const english = reportWords((key, params) => translate("en", key, params));

  it("masks the report by default and says what it masked", () => {
    const photo = FindingSchema.parse({
      ...finding,
      id: "f-p",
      fingerprint: "fp-p",
      title: "Saved in C:\\Users\\bob\\Pictures\\IMG.jpg",
      description: "Taken at 41.008200, 28.978400.",
      evidenceIds: ["ev-p", "ev-s"],
    });
    const rows = [
      EvidenceSchema.parse({ ...evidence, id: "ev-p", findingId: "f-p", content: "path C:\\Users\\bob\\x.txt" }),
      EvidenceSchema.parse({ ...evidence, id: "ev-s", findingId: "f-p", title: "Location", content: "41.0082, 28.9784", sensitivity: "sensitive" }),
    ];
    const build = (mask: boolean) =>
      buildEngagementReport({
        engagement,
        findings: [photo],
        evidence: rows,
        retests: [],
        options: { ...DEFAULT_REPORT_OPTIONS, mask },
        words: english,
        now: T,
      });

    const masked = build(true);
    expect(masked.markdown).not.toMatch(/bob|41\.0082/);
    expect(masked.markdown).toContain("### Saved in …\\\\IMG.jpg");
    expect(masked.markdown).toContain("Taken at \\[location hidden\\].");
    expect(masked.model.masked).toEqual({ locations: 1, paths: 2, sensitive: 1 });

    const open = build(false);
    expect(open.markdown).toContain("C:\\\\Users\\\\bob\\\\Pictures\\\\IMG.jpg");
    expect(open.markdown).toContain("41.0082, 28.9784");
    expect(open.model.masked).toEqual({ locations: 0, paths: 0, sensitive: 0 });
  });
});
