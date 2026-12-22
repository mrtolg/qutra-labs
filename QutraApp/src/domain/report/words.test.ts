import { describe, expect, it } from "vitest";
import { cvssText, ENGLISH_WORDS, periodText } from "./words";

const DAY = 86_400_000;
const T = Date.UTC(2026, 9, 1);

describe("report words", () => {
  it("says where evidence came from without the app's own ids", () => {
    const named = ["builtin:http", "analysis:strings", "tool:exiftool", "import:sarif", "run:run-1a2b (stdout)", "manual"].map(
      ENGLISH_WORDS.sourceName,
    );
    expect(named).toEqual([
      "Built-in check: HTTP",
      "Built-in file analysis: strings",
      "Program: exiftool",
      "Imported scan: SARIF",
      "Program output",
      "Added by the tester",
    ]);
    expect(ENGLISH_WORDS.sourceName("Burp Suite")).toBe("Burp Suite");
  });

  it("writes a period from the dates it has", () => {
    expect(periodText(ENGLISH_WORDS, T, T + DAY)).toBe("2026-10-01 – 2026-10-02");
    expect(periodText(ENGLISH_WORDS, T)).toBe("2026-10-01");
    expect(periodText(ENGLISH_WORDS)).toBe("");
  });

  it("writes a CVSS score, a vector, or both", () => {
    expect(cvssText({ score: 9, vector: "CVSS:3.1/AV:N", version: "3.1" })).toBe("9.0 · CVSS:3.1/AV:N");
    expect(cvssText({ score: undefined, vector: "CVSS:3.1/AV:N", version: "3.1" })).toBe("CVSS:3.1/AV:N");
    expect(cvssText(null)).toBe("");
  });
});
