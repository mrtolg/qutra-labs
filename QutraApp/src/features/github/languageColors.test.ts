import { describe, expect, it } from "vitest";
import { GITHUB_LANGUAGE_COLORS, languageColor } from "./languageColors";

describe("GitHub language colours", () => {
  it("come from the one constant, with a token for anything unknown", () => {
    expect(languageColor("Rust")).toBe(GITHUB_LANGUAGE_COLORS.Rust);
    expect(languageColor("COBOL")).toBe("var(--faint)");
  });

  it("are all plain hex colours, so a dot can always be painted", () => {
    for (const [language, colour] of Object.entries(GITHUB_LANGUAGE_COLORS)) {
      expect(colour, language).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });
});
