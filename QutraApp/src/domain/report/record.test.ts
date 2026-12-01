import { describe, expect, it } from "vitest";
import { REPORT_BODY_LIMIT } from "@/domain/findings";
import { createReportRecord, reportDownloadName } from "./record";

const T = 1_700_000_000_000;
const base = {
  engagementId: "eng-1",
  title: "Training Lab — report",
  findingIds: ["f-9"],
  summary: "1 finding(s).",
  sha256: "ef".repeat(32),
  now: T,
};

describe("createReportRecord", () => {
  it("records the file's format, findings and hash, with a bounded Markdown copy", () => {
    const report = createReportRecord({ ...base, format: "markdown", body: "x".repeat(REPORT_BODY_LIMIT + 5) });
    expect(report).toMatchObject({
      engagementId: "eng-1",
      format: "markdown",
      includedFindingIds: ["f-9"],
      generatedAt: T,
      sha256: "ef".repeat(32),
    });
    expect(report.body.endsWith("…[truncated]")).toBe(true);
  });

  it("keeps no body for a Word document", () => {
    expect(createReportRecord({ ...base, format: "docx" })).toMatchObject({ format: "docx", body: "" });
  });
});

describe("reportDownloadName", () => {
  it("slugifies the investigation's title and names the format", () => {
    expect(reportDownloadName("My Lab!", T, "markdown")).toBe("qutra-report-my-lab-2023-11-14.md");
    expect(reportDownloadName("Ağ", T, "docx")).toBe("qutra-report-a-2023-11-14.docx");
  });
});
