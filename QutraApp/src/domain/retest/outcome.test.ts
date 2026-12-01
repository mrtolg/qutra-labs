import { describe, expect, it } from "vitest";
import { FindingSchema, FindingStatus, type Finding } from "@/domain/findings";
import { applyRetestOutcome, correctRetestOutcome, retestHistoryKey, statusAfterRetest } from "./outcome";

const T = 1_700_000_000_000;

const finding = (status: FindingStatus): Finding =>
  FindingSchema.parse({
    id: "fnd_1",
    title: "Weak HSTS",
    status,
    fingerprint: "fp",
    firstSeen: T,
    lastSeen: T,
    createdAt: T,
    updatedAt: T,
    history: [{ at: T, to: status, note: "imported" }],
  });

describe("statusAfterRetest", () => {
  it("verifies a fixed finding from any status", () => {
    for (const status of FindingStatus.options) expect(statusAfterRetest(status, "fixed")).toBe("verified");
  });

  it("reopens a finding thought fixed that is not, and leaves any other status", () => {
    expect(statusAfterRetest("mitigated", "not_fixed")).toBe("reopened");
    expect(statusAfterRetest("verified", "not_fixed")).toBe("reopened");
    expect(statusAfterRetest("confirmed", "not_fixed")).toBe("confirmed");
    expect(statusAfterRetest("in_progress", "not_fixed")).toBe("in_progress");
    expect(statusAfterRetest("risk_accepted", "not_fixed")).toBe("risk_accepted");
  });

  it("puts a partly fixed finding in progress", () => {
    expect(statusAfterRetest("mitigated", "partly_fixed")).toBe("in_progress");
    expect(statusAfterRetest("new", "partly_fixed")).toBe("in_progress");
  });
});

describe("applyRetestOutcome", () => {
  it("records the change in the history with the outcome", () => {
    const after = applyRetestOutcome(finding("mitigated"), "not_fixed", T + 1000);
    expect(after.status).toBe("reopened");
    expect(after.updatedAt).toBe(T + 1000);
    expect(after.history.at(-1)).toEqual({ at: T + 1000, from: "mitigated", to: "reopened", note: "retest_not_fixed" });
    expect(after.history).toHaveLength(2);
  });

  it("keeps a history entry when the status does not change", () => {
    const after = applyRetestOutcome(finding("confirmed"), "not_fixed", T + 1000);
    expect(after.status).toBe("confirmed");
    expect(after.history.at(-1)).toEqual({ at: T + 1000, from: "confirmed", to: "confirmed", note: "retest_not_fixed" });
  });

  it("counts an issue still there as seen again, and a fixed one as not", () => {
    expect(applyRetestOutcome(finding("confirmed"), "not_fixed", T + 1000).lastSeen).toBe(T + 1000);
    expect(applyRetestOutcome(finding("confirmed"), "partly_fixed", T + 1000).lastSeen).toBe(T + 1000);
    expect(applyRetestOutcome(finding("confirmed"), "fixed", T + 1000).lastSeen).toBe(T);
  });

  it("reads the outcome back from a history note", () => {
    expect(retestHistoryKey("retest_partly_fixed")).toBe("partly_fixed");
    expect(retestHistoryKey("retest_corrected_fixed")).toBe("corrected_fixed");
    expect(retestHistoryKey("imported")).toBeNull();
  });
});

describe("correctRetestOutcome", () => {
  it("maps the new outcome from the status before the retest, and keeps both entries", () => {
    const recorded = applyRetestOutcome(finding("mitigated"), "fixed", T + 1000);
    const corrected = correctRetestOutcome(recorded, T + 1000, "not_fixed", T + 2000);
    expect(corrected.status).toBe("reopened");
    expect(corrected.history.slice(-2)).toEqual([
      { at: T + 1000, from: "mitigated", to: "verified", note: "retest_fixed" },
      { at: T + 2000, from: "verified", to: "reopened", note: "retest_corrected_not_fixed" },
    ]);
    // Corrected back, it ends where the first record put it.
    expect(correctRetestOutcome(corrected, T + 1000, "fixed", T + 3000).status).toBe("verified");
  });

  it("returns an unchanged status when the correction says so", () => {
    const recorded = applyRetestOutcome(finding("confirmed"), "fixed", T + 1000);
    expect(correctRetestOutcome(recorded, T + 1000, "not_fixed", T + 2000).status).toBe("confirmed");
  });

  it("leaves a status the tester set after the retest", () => {
    const recorded = applyRetestOutcome(finding("mitigated"), "fixed", T + 1000);
    const accepted: Finding = {
      ...recorded,
      status: "risk_accepted",
      history: [...recorded.history, { at: T + 1500, from: "verified", to: "risk_accepted", note: "" }],
    };
    const corrected = correctRetestOutcome(accepted, T + 1000, "not_fixed", T + 2000);
    expect(corrected.status).toBe("risk_accepted");
    expect(corrected.history.at(-1)).toEqual({ at: T + 2000, from: "risk_accepted", to: "risk_accepted", note: "retest_corrected_not_fixed" });
  });
});
