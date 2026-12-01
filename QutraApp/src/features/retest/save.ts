import { RetestSchema, type Evidence, type Retest, type RetestCheck, type RetestOutcome } from "@/domain/findings";
import { applyRetestOutcome, correctRetestOutcome } from "@/domain/retest";
import { link } from "@/domain/retest/evidenceLinks";
import { getDb } from "@/lib/db/database";
import { createId } from "@/lib/id";

/* What a retest writes: new evidence, as soon as a check produced it; the
   retest record with the finding's new status, once the tester chose the
   outcome; and a correction of that record. */

/** Keep new evidence and add it to the retested finding's list. Other
    findings that share the earlier evidence are left as they are. */
export function keepRetestEvidence(item: Evidence, at: number): void {
  const db = getDb();
  const records = { findings: db.collection("findings").getAll(), evidence: [...db.collection("evidence").getAll(), item] };
  const changed = link(records, item.findingId ?? "", [item.id], at);
  db.collection("evidence").bulkPut([item, ...changed.evidence]);
  db.collection("findings").bulkPut(changed.findings);
}

export interface RetestEntry {
  findingId: string;
  outcome: RetestOutcome;
  note: string;
  before: string[];
  after: string[];
  checks: RetestCheck[];
  scopeRevision: number;
  at: number;
}

/** Save the retest and move the finding to the status its outcome maps to. */
export function recordRetest(entry: RetestEntry): Retest {
  const db = getDb();
  const finding = db.collection("findings").get(entry.findingId);
  if (!finding?.engagementId) throw new Error("finding_not_found");
  const retest = RetestSchema.parse({
    id: createId("rt"),
    engagementId: finding.engagementId,
    ...entry,
    note: entry.note.trim(),
    createdAt: entry.at,
  });
  // The record first: a status change without it would have no reason.
  db.collection("retests").put(retest);
  db.collection("findings").put(applyRetestOutcome(finding, entry.outcome, entry.at));
  return retest;
}

/** Change a recorded retest's outcome or note. The record keeps its date and
    what it said before; the finding changes only with the outcome. */
export function correctRetest(id: string, outcome: RetestOutcome, note: string, at: number): void {
  const db = getDb();
  const retest = db.collection("retests").get(id);
  const finding = retest && db.collection("findings").get(retest.findingId);
  if (!retest || !finding) throw new Error("retest_not_found");
  db.collection("retests").put({
    ...retest,
    outcome,
    note: note.trim(),
    corrections: [...retest.corrections, { at, outcome: retest.outcome, note: retest.note }],
  });
  if (outcome !== retest.outcome) db.collection("findings").put(correctRetestOutcome(finding, retest.at, outcome, at));
}
