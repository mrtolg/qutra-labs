import { EvidenceSchema, type CheckTool, type Evidence, type RetestCheck } from "@/domain/findings";
import type { AuthorizationScope } from "@/domain/lab";
import { evaluateTarget } from "@/domain/lab/scope";
import { clipRunOutput, evidenceFromText } from "@/domain/lab/evidenceOps";
import { checkStateFor, retestEvidenceTitle, type PlannedCheck } from "@/domain/retest";
import type { AnalysisRun } from "@/lib/analysis";
import type { ScopeAttestation } from "@/lib/builtinTools";
import { sha256Hex } from "@/lib/hash";
import { createId } from "@/lib/id";

/* One check of a retest, run again through the gates the original went
   through. A built-in check gets a fresh scope decision and attestation
   (Rust checks it again); a program run goes through the run supervisor,
   which checks consent, the program's identity and the file's hash. A
   refusal or failure is returned as such, never retried around. */

export interface CheckRunDeps {
  builtin: Record<CheckTool, (requestId: string, target: string, scope: ScopeAttestation) => Promise<unknown>>;
  external: {
    run(engagementId: string, fileId: string, tool: string, rulesFileId?: string): Promise<AnalysisRun>;
    output(runId: string): Promise<string>;
  };
  /** The check's report as the text Save keeps, in the reader's language. */
  text(tool: CheckTool, report: unknown): string;
  newRequestId(tool: string): string;
  now(): number;
}

export interface CheckContext {
  engagementId: string;
  findingId: string;
  /** The investigation's scope as it is now. */
  scope: AuthorizationScope | undefined;
}

export interface CheckResult {
  check: RetestCheck;
  /** The output compared against: the newest evidence, or the run's log. */
  before: string;
  /** The new output in full; the evidence keeps a long one cut. */
  output?: string;
  /** The new evidence, not yet saved. */
  after?: Evidence;
}

const codeOf = (caught: unknown) => (typeof caught === "string" && caught ? caught : "unknown");

export async function runPlannedCheck(planned: PlannedCheck, ctx: CheckContext, deps: CheckRunDeps): Promise<CheckResult> {
  const { replay, latest } = planned;
  if (replay.kind === "check") {
    const target = replay.target;
    const failed = (errorCode: string): CheckResult => ({
      check: { tool: replay.tool, target, state: checkStateFor(errorCode), errorCode },
      before: latest.content,
    });
    const at = deps.now();
    const decision = evaluateTarget(target, ctx.scope, at);
    if (!decision.allowed) return failed(decision.reason);
    const attestation: ScopeAttestation = {
      scopeId: ctx.scope?.id ?? "",
      scopeRevision: ctx.scope?.revision ?? 0,
      target,
      allowed: true,
      reason: decision.reason,
      decidedAt: at,
      expiresAt: ctx.scope?.expiresAt,
    };
    let report: unknown;
    try {
      report = await deps.builtin[replay.tool](deps.newRequestId(replay.tool), target, attestation);
    } catch (caught) {
      return failed(codeOf(caught));
    }
    const done = deps.now();
    const evidence = await evidenceFromText({
      engagementId: ctx.engagementId,
      findingId: ctx.findingId,
      title: retestEvidenceTitle(latest.title, done),
      content: deps.text(replay.tool, report),
      now: done,
    });
    return {
      check: { tool: replay.tool, target, state: "ok" },
      before: latest.content,
      output: evidence.content,
      after: {
        ...evidence,
        source: `builtin:${replay.tool}`,
        sensitivity: latest.sensitivity,
        includeInReport: latest.includeInReport,
        check: { tool: replay.tool, target, scopeRevision: attestation.scopeRevision },
      },
    };
  }

  const failed = (errorCode: string): CheckResult => ({
    check: { tool: replay.descriptorId, target: replay.fileId, state: checkStateFor(errorCode), errorCode },
    before: latest.content,
  });
  let run: AnalysisRun;
  try {
    run = await deps.external.run(ctx.engagementId, replay.fileId, replay.descriptorId, replay.rulesFileId);
  } catch (caught) {
    return failed(codeOf(caught));
  }
  if (run.state !== "finished") return failed(run.error || "unknown");
  // The earlier run's log is what it printed; the evidence may hold only a
  // pinned observation. A log the user since deleted leaves the evidence.
  const before = await deps.external.output(replay.runId).catch(() => latest.content);
  let output: string;
  try {
    output = await deps.external.output(run.id);
  } catch (caught) {
    return failed(codeOf(caught));
  }
  const content = clipRunOutput(output);
  const done = deps.now();
  const evidence = EvidenceSchema.parse({
    id: createId("ev"),
    findingId: ctx.findingId,
    engagementId: ctx.engagementId,
    runId: run.id,
    fileId: replay.fileId,
    kind: "output",
    title: retestEvidenceTitle(latest.title, done),
    content,
    sha256: content ? await sha256Hex(content) : "",
    capturedAt: done,
    source: `tool:${replay.descriptorId}`,
    sensitivity: latest.sensitivity,
    includeInReport: latest.includeInReport,
    createdAt: done,
  });
  return { check: { tool: replay.descriptorId, target: replay.fileId, state: "ok" }, before, output, after: evidence };
}

/** The result of a check run before the panel was closed, put together
    again from what was kept: a program run's logs in full while they exist. */
export async function restoreCheck(
  planned: PlannedCheck,
  check: RetestCheck,
  after: Evidence | undefined,
  external: Pick<CheckRunDeps["external"], "output">,
): Promise<CheckResult> {
  const { replay, latest } = planned;
  if (check.state !== "ok" || !after) return { check, before: latest.content };
  if (replay.kind === "check" || !after.runId) return { check, before: latest.content, output: after.content, after };
  const [before, output] = await Promise.all([
    external.output(replay.runId).catch(() => latest.content),
    external.output(after.runId).catch(() => after.content),
  ]);
  return { check, before, output, after };
}
