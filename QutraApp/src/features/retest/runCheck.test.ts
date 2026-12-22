import { describe, expect, it, vi } from "vitest";
import { EvidenceSchema } from "@/domain/findings";
import { EVIDENCE_TEXT_LIMIT } from "@/domain/lab/evidenceOps";
import { AuthorizationScopeSchema } from "@/domain/lab";
import type { PlannedCheck } from "@/domain/retest";
import type { AnalysisRun } from "@/lib/analysis";
import { restoreCheck, runPlannedCheck, type CheckRunDeps } from "./runCheck";

const T = Date.parse("2026-12-01T10:00:00Z");

const scope = AuthorizationScopeSchema.parse({
  id: "sc1",
  engagementId: "eng1",
  allowedTargets: ["example.com"],
  testerAck: true,
  revision: 3,
  createdAt: T,
  updatedAt: T,
});

const ctx = { engagementId: "eng1", findingId: "fnd1", scope };

const before = EvidenceSchema.parse({
  id: "ev_before",
  engagementId: "eng1",
  findingId: "fnd1",
  title: "HTTP · https://app.example.com/",
  content: "[warn] hsts = max-age=86400",
  source: "builtin:http",
  check: { tool: "http", target: "https://app.example.com/", scopeRevision: 2 },
  capturedAt: T - 86_400_000,
  createdAt: T - 86_400_000,
});

const httpCheck: PlannedCheck = {
  key: "check:http:https://app.example.com/",
  replay: { kind: "check", tool: "http", target: "https://app.example.com/", scopeRevision: 2 },
  latest: before,
};

function deps(overrides: Partial<CheckRunDeps> = {}): CheckRunDeps {
  return {
    builtin: { http: vi.fn(async () => ({ hsts: "max-age=31536000" })), tls: vi.fn(), rdap: vi.fn() },
    external: { run: vi.fn(), output: vi.fn() },
    text: (_tool, report) => `[pass] hsts = ${(report as { hsts: string }).hsts}`,
    newRequestId: (tool) => `${tool}-1`,
    now: () => T,
    ...overrides,
  };
}

describe("runPlannedCheck: built-in checks", () => {
  it("sends the recorded target with a fresh attestation under today's scope, and returns dated evidence", async () => {
    const d = deps();
    const result = await runPlannedCheck(httpCheck, ctx, d);
    expect(d.builtin.http).toHaveBeenCalledWith("http-1", "https://app.example.com/", {
      scopeId: "sc1",
      scopeRevision: 3,
      target: "https://app.example.com/",
      allowed: true,
      reason: "allowed_in_scope",
      decidedAt: T,
      expiresAt: undefined,
    });
    expect(result.check).toEqual({ tool: "http", target: "https://app.example.com/", state: "ok" });
    expect(result.before).toBe(before.content);
    expect(result.after).toMatchObject({
      engagementId: "eng1",
      findingId: "fnd1",
      kind: "text",
      title: "HTTP · https://app.example.com/ · 2026-12-01",
      content: "[pass] hsts = max-age=31536000",
      source: "builtin:http",
      check: { tool: "http", target: "https://app.example.com/", scopeRevision: 3 },
    });
    expect(result.after?.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(result.output).toBe("[pass] hsts = max-age=31536000");
  });

  it("keeps the new evidence out of the report when the earlier one was kept out", async () => {
    const latest = { ...before, includeInReport: false };
    const result = await runPlannedCheck({ ...httpCheck, latest }, ctx, deps());
    expect(result.after?.includeInReport).toBe(false);
  });

  it("refuses, without sending anything, a target today's scope does not allow", async () => {
    const d = deps();
    const expired = { ...scope, expiresAt: T - 1 };
    const result = await runPlannedCheck(httpCheck, { ...ctx, scope: expired }, d);
    expect(d.builtin.http).not.toHaveBeenCalled();
    expect(result).toEqual({
      check: { tool: "http", target: "https://app.example.com/", state: "refused", errorCode: "scope_expired" },
      before: before.content,
    });
  });

  it("records what the desktop side refused or what failed", async () => {
    const refused = await runPlannedCheck(httpCheck, ctx, deps({ builtin: { http: vi.fn(async () => Promise.reject("consent_required")), tls: vi.fn(), rdap: vi.fn() } }));
    expect(refused.check).toMatchObject({ state: "refused", errorCode: "consent_required" });
    const failed = await runPlannedCheck(httpCheck, ctx, deps({ builtin: { http: vi.fn(async () => Promise.reject("timeout")), tls: vi.fn(), rdap: vi.fn() } }));
    expect(failed.check).toMatchObject({ state: "failed", errorCode: "timeout" });
    expect(failed.after).toBeUndefined();
  });
});

describe("runPlannedCheck: program runs on a file", () => {
  const observed = EvidenceSchema.parse({
    id: "ev_obs",
    engagementId: "eng1",
    findingId: "fnd1",
    kind: "observation",
    runId: "run-old",
    fileId: "file1",
    title: "GPS position",
    content: "exiftool.gps = …",
    source: "tool:exiftool",
    sensitivity: "sensitive",
    capturedAt: T - 1000,
    createdAt: T - 1000,
  });
  const fileCheck: PlannedCheck = {
    key: "file:exiftool:file1:",
    replay: { kind: "file", runId: "run-old", descriptorId: "exiftool", fileId: "file1" },
    latest: observed,
  };
  const run = (fields: Partial<AnalysisRun>): AnalysisRun => ({
    id: "run-new",
    kind: "external",
    engagementId: "eng1",
    fileId: "file1",
    analyzer: "exiftool",
    state: "finished",
    startedAt: T,
    endedAt: T,
    trigger: { by: "user" },
    fileSha256: "",
    limited: false,
    observations: [],
    outputs: [],
    ...fields,
  });

  it("runs the same program on the same file and compares the two runs' logs", async () => {
    const output = vi.fn(async (id: string) => (id === "run-old" ? "GPS Position : 41 N" : "GPS Position : (none)"));
    const d = deps({ external: { run: vi.fn(async () => run({})), output } });
    const result = await runPlannedCheck(fileCheck, ctx, d);
    expect(d.external.run).toHaveBeenCalledWith("eng1", "file1", "exiftool", undefined);
    expect(result.before).toBe("GPS Position : 41 N");
    expect(result.check).toEqual({ tool: "exiftool", target: "file1", state: "ok" });
    expect(result.after).toMatchObject({
      runId: "run-new",
      fileId: "file1",
      kind: "output",
      source: "tool:exiftool",
      content: "GPS Position : (none)",
      title: "GPS position · 2026-12-01",
      sensitivity: "sensitive",
    });
  });

  it("compares both logs in full when the kept evidence has to be cut", async () => {
    const log = `${"line\n".repeat(EVIDENCE_TEXT_LIMIT / 5 + 100)}last line`;
    const d = deps({ external: { run: vi.fn(async () => run({})), output: vi.fn(async () => log) } });
    const result = await runPlannedCheck(fileCheck, ctx, d);
    expect(result.output).toBe(result.before);
    expect(result.after!.content.length).toBeLessThan(log.length);
    expect(result.after!.content).toMatch(/…\[truncated\]$/);
  });

  it("falls back to the evidence when the earlier log is gone", async () => {
    const output = vi.fn(async (id: string) => (id === "run-old" ? Promise.reject("output_changed") : "new"));
    const result = await runPlannedCheck(fileCheck, ctx, deps({ external: { run: vi.fn(async () => run({})), output } }));
    expect(result.before).toBe(observed.content);
  });

  it("shows the same comparison again after the panel was closed", async () => {
    const output = vi.fn(async (id: string) => (id === "run-old" ? "GPS Position : 41 N" : "GPS Position : (none)"));
    const first = await runPlannedCheck(fileCheck, ctx, deps({ external: { run: vi.fn(async () => run({})), output } }));
    expect(await restoreCheck(fileCheck, first.check, first.after, { output })).toEqual(first);
    // Logs the user has since deleted leave the evidence itself.
    const gone = await restoreCheck(fileCheck, first.check, first.after, { output: vi.fn(async () => Promise.reject("output_missing")) });
    expect(gone).toMatchObject({ before: observed.content, output: first.after!.content });
  });

  it("records a run the supervisor blocked as refused", async () => {
    const d = deps({ external: { run: vi.fn(async () => run({ state: "failed", error: "tool_identity_changed" })), output: vi.fn() } });
    const result = await runPlannedCheck(fileCheck, ctx, d);
    expect(result.check).toEqual({ tool: "exiftool", target: "file1", state: "refused", errorCode: "tool_identity_changed" });
    expect(d.external.output).not.toHaveBeenCalled();
  });
});
