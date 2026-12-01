import { describe, expect, it } from "vitest";
import { checkStateFor, retestEvidenceTitle } from "./evidence";

const DEC_1 = Date.parse("2026-12-01T10:00:00Z");
const DEC_9 = Date.parse("2026-12-09T10:00:00Z");

describe("retestEvidenceTitle", () => {
  it("adds the retest's date to the title", () => {
    expect(retestEvidenceTitle("HTTP · https://app.example.com/login", DEC_1)).toBe("HTTP · https://app.example.com/login · 2026-12-01");
  });

  it("replaces the date of an earlier retest instead of adding a second", () => {
    expect(retestEvidenceTitle("TLS · app.example.com:443 · 2026-12-01", DEC_9)).toBe("TLS · app.example.com:443 · 2026-12-09");
  });

  it("keeps the date of a long title, so the next retest can still replace it", () => {
    const first = retestEvidenceTitle(`HTTP · https://app.example.com/${"a".repeat(200)}`, DEC_1);
    expect(first).toHaveLength(160);
    expect(first).toMatch(/ · 2026-12-01$/);
    expect(retestEvidenceTitle(first, DEC_9)).toBe(first.replace("2026-12-01", "2026-12-09"));
  });

  it("uses the tester's own calendar day", () => {
    expect(retestEvidenceTitle("TLS", new Date(2026, 11, 2, 0, 30).getTime())).toBe("TLS · 2026-12-02");
    expect(retestEvidenceTitle("TLS", new Date(2026, 11, 2, 23, 30).getTime())).toBe("TLS · 2026-12-02");
  });
});

describe("checkStateFor", () => {
  it("counts a gate's refusal as refused", () => {
    for (const code of ["consent_required", "scope_expired", "scope_stale", "out_of_scope", "outside_window", "tool_identity_changed", "tool_path_missing", "consent_revoked", "file_changed"]) {
      expect(checkStateFor(code), code).toBe("refused");
    }
  });

  it("counts anything else as failed", () => {
    for (const code of ["timeout", "dns_failed", "connect_failed", "desktop_only", "unknown"]) {
      expect(checkStateFor(code), code).toBe("failed");
    }
  });
});
