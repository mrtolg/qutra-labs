import type { Finding, FindingStatus, RetestOutcome } from "@/domain/findings";

/* What a retest's outcome does to the finding. The tester chooses the
   outcome; this only maps it to a status and keeps the change in the
   finding's history, also when the status stays as it was. */

/** Statuses that say the issue was dealt with: finding it again reopens it. */
const FIXED_STATUSES: readonly FindingStatus[] = ["mitigated", "verified"];

export function statusAfterRetest(current: FindingStatus, outcome: RetestOutcome): FindingStatus {
  switch (outcome) {
    case "fixed":
      return "verified";
    case "partly_fixed":
      return "in_progress";
    case "not_fixed":
      return FIXED_STATUSES.includes(current) ? "reopened" : current;
  }
}

/** The history note a retest leaves, one per outcome. */
export const retestHistoryNote = (outcome: RetestOutcome) => `retest_${outcome}`;

/** Which words a history note stands for: an outcome, or `corrected_` and
    one. Null for a note no retest left. */
export function retestHistoryKey(note: string): RetestOutcome | `corrected_${RetestOutcome}` | null {
  const match = /^retest_((?:corrected_)?(?:fixed|not_fixed|partly_fixed))$/.exec(note);
  return match ? (match[1] as RetestOutcome) : null;
}

/** The finding after a retest at `at`. An issue still there, wholly or in
    part, was seen again then. */
export function applyRetestOutcome(finding: Finding, outcome: RetestOutcome, at: number): Finding {
  const status = statusAfterRetest(finding.status, outcome);
  return {
    ...finding,
    status,
    lastSeen: outcome === "fixed" ? finding.lastSeen : Math.max(finding.lastSeen, at),
    updatedAt: at,
    history: [...finding.history, { at, from: finding.status, to: status, note: retestHistoryNote(outcome) }],
  };
}

/** The status a correction of the finding's last retest leads to. The new
    outcome is mapped from the status before that retest. A status set after
    it is the tester's own and stays. */
export function statusAfterCorrection(finding: Finding, retestAt: number, outcome: RetestOutcome): FindingStatus {
  const recorded = finding.history.find((entry) => entry.at === retestAt && retestHistoryKey(entry.note));
  const latest = finding.history.at(-1);
  if (!recorded?.from || !latest || !retestHistoryKey(latest.note)) return finding.status;
  return statusAfterRetest(recorded.from, outcome);
}

/** The finding after its last retest is corrected at `at`: the history
    keeps the first entry and gains one for the correction. */
export function correctRetestOutcome(finding: Finding, retestAt: number, outcome: RetestOutcome, at: number): Finding {
  const status = statusAfterCorrection(finding, retestAt, outcome);
  return {
    ...finding,
    status,
    updatedAt: at,
    history: [...finding.history, { at, from: finding.status, to: status, note: `retest_corrected_${outcome}` }],
  };
}
