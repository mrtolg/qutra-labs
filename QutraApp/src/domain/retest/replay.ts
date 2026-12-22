import type { CheckTool, Evidence, Finding } from "@/domain/findings";
import { evidenceOf } from "@/domain/lab/evidenceLinks";

/* Which of a finding's evidence can be produced again, and how. Evidence
   is replayable only when it records what produced it:

   - a built-in check's result carries `check` (the tool and the target it
     was sent to);
   - a program run on an investigation file carries its run id, and the run
     names the program and the file (and a rules file, for YARA).

   Everything else (imports, typed notes, profile and form runs whose
   inputs were not kept, built-in checks saved before `check` existed) is
   not, and the tester attaches new evidence by hand. */

/** What the run ledger says about a program run on a file. */
export interface FileRunFacts {
  descriptorId: string;
  fileId: string;
  rulesFileId?: string;
}

export type Replay =
  | { kind: "check"; tool: CheckTool; target: string; scopeRevision?: number }
  | { kind: "file"; runId: string; descriptorId: string; fileId: string; rulesFileId?: string };

export type NotReplayableReason =
  /** Nothing records what produced it. */
  | "no_source"
  /** Qutra's own analysis of a file: the same bytes give the same answer. */
  | "same_file"
  /** A run whose inputs were not kept, so it cannot be repeated as it was. */
  | "run_inputs_not_kept"
  /** A program run the ledger does not list (or cannot be read here). */
  | "run_unknown";

export type ReplayVerdict = { replayable: true; replay: Replay } | { replayable: false; reason: NotReplayableReason };

/** Evidence a program run on a file left: its source names the program. */
const fromFileRun = (item: Evidence) => item.source.startsWith("tool:");
const fromFileAnalysis = (item: Evidence) => item.source.startsWith("analysis:");

export function replayOf(item: Evidence, runs: ReadonlyMap<string, FileRunFacts>): ReplayVerdict {
  if (item.check) {
    return { replayable: true, replay: { kind: "check", ...item.check } };
  }
  if (fromFileAnalysis(item)) return { replayable: false, reason: "same_file" };
  if (!item.runId) return { replayable: false, reason: "no_source" };
  const run = runs.get(item.runId);
  if (run) {
    return {
      replayable: true,
      replay: {
        kind: "file",
        runId: item.runId,
        descriptorId: run.descriptorId,
        fileId: run.fileId,
        ...(run.rulesFileId ? { rulesFileId: run.rulesFileId } : {}),
      },
    };
  }
  return { replayable: false, reason: fromFileRun(item) ? "run_unknown" : "run_inputs_not_kept" };
}

/** Two pieces of evidence from the same check on the same target replay as one. */
export function replayKey(replay: Replay): string {
  return replay.kind === "check"
    ? `check:${replay.tool}:${replay.target.trim().toLowerCase()}`
    : `file:${replay.descriptorId}:${replay.fileId}:${replay.rulesFileId ?? ""}`;
}

export interface PlannedCheck {
  key: string;
  replay: Replay;
  /** The newest evidence from this check: what the new output is compared with. */
  latest: Evidence;
}

export interface RetestPlan {
  checks: PlannedCheck[];
  /** Evidence that cannot be produced again, with why. */
  manual: { evidence: Evidence; reason: NotReplayableReason }[];
}

const newer = (a: Evidence, b: Evidence) => a.capturedAt > b.capturedAt || (a.capturedAt === b.capturedAt && a.createdAt > b.createdAt);

/** What a retest of the finding runs again: one check per distinct check
    and target, replaying its newest evidence, so a check retested before is
    replayed from the last retest's output. */
export function planRetest(
  finding: Pick<Finding, "evidenceIds">,
  evidence: readonly Evidence[],
  runs: ReadonlyMap<string, FileRunFacts>,
): RetestPlan {
  const byKey = new Map<string, PlannedCheck>();
  const manual: RetestPlan["manual"] = [];
  for (const item of evidenceOf(finding, evidence)) {
    const verdict = replayOf(item, runs);
    if (!verdict.replayable) {
      manual.push({ evidence: item, reason: verdict.reason });
      continue;
    }
    const key = replayKey(verdict.replay);
    const known = byKey.get(key);
    if (!known || newer(item, known.latest)) byKey.set(key, { key, replay: verdict.replay, latest: item });
  }
  const checks = [...byKey.values()].sort((a, b) => a.latest.capturedAt - b.latest.capturedAt);
  return { checks, manual };
}

/** The evidence a retest compares against: each check's newest, and every
    piece that cannot be replayed. */
export function beforeIds(plan: RetestPlan): string[] {
  return [...plan.checks.map((check) => check.latest.id), ...plan.manual.map((item) => item.evidence.id)];
}
