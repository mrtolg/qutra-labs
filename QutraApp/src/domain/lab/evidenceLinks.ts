import type { Evidence, Finding } from "@/domain/findings";
import { withStatus } from "./findingsOps";

/* Which evidence supports which finding. One piece of evidence can support
   many findings, and `Finding.evidenceIds` is where the links are kept.

   `Evidence.findingId` holds the first of them, written so that an earlier
   version still finds it, and read only by `unionStoredLinks` when records
   are loaded. The functions below keep it true: a stale one would bring a
   removed link back at the next load. Those that change links return only
   the records they changed, for the caller to save. */

export interface LinkedRecords {
  findings: Finding[];
  evidence: Evidence[];
}

type Records = { findings: readonly Finding[]; evidence: readonly Evidence[] };

/** The history note of a finding that lost its last evidence while confirmed. */
export const UNPROVEN_NOTE = "evidence_removed";

/** The finding's evidence that still exists, in the order it was attached. */
export function evidenceOf(finding: Pick<Finding, "evidenceIds">, evidence: readonly Evidence[]): Evidence[] {
  return finding.evidenceIds
    .map((id) => evidence.find((item) => item.id === id))
    .filter((item): item is Evidence => item !== undefined);
}

export function findingsOf(evidenceId: string, findings: readonly Finding[]): Finding[] {
  return findings.filter((finding) => finding.evidenceIds.includes(evidenceId));
}

export function hasEvidence(finding: Pick<Finding, "evidenceIds">, evidence: readonly Evidence[]): boolean {
  return evidence.some((item) => finding.evidenceIds.includes(item.id));
}

/** How much evidence each finding has, for lists: one pass over both. */
export function evidenceCountByFinding(
  findings: readonly Finding[],
  evidence: readonly Evidence[],
): Map<string, number> {
  const existing = new Set(evidence.map((item) => item.id));
  return new Map(
    findings.map((finding) => [finding.id, finding.evidenceIds.filter((id) => existing.has(id)).length]),
  );
}

export function findingsMissingEvidence(findings: readonly Finding[], evidence: readonly Evidence[]): Finding[] {
  const counts = evidenceCountByFinding(findings, evidence);
  return findings.filter((finding) => counts.get(finding.id) === 0);
}

/** The confirmed findings that would be left without evidence if this
    evidence were removed, or only taken off `findingId`. */
export function leftUnproven(records: Records, evidenceId: string, findingId?: string): Finding[] {
  const others = records.evidence.filter((item) => item.id !== evidenceId);
  return findingsOf(evidenceId, records.findings).filter(
    (finding) =>
      (findingId === undefined || finding.id === findingId) &&
      finding.status === "confirmed" &&
      !hasEvidence(finding, others),
  );
}

export function link(records: Records, findingId: string, evidenceIds: readonly string[], now: number): LinkedRecords {
  const finding = records.findings.find((item) => item.id === findingId);
  if (!finding) throw new Error("finding_not_found");
  const rows = evidenceIds.map((id) => {
    const row = records.evidence.find((item) => item.id === id);
    if (!row) throw new Error("evidence_not_found");
    return row;
  });
  const added = evidenceIds.filter((id) => !finding.evidenceIds.includes(id));
  return {
    findings:
      added.length > 0
        ? [{ ...finding, evidenceIds: [...new Set([...finding.evidenceIds, ...added])], updatedAt: now }]
        : [],
    evidence: rows
      .filter((row) => row.findingId !== findingId && !hasFirstLink(row, records.findings))
      .map((row) => ({ ...row, findingId })),
  };
}

export function unlink(records: Records, findingId: string, evidenceId: string, now: number): LinkedRecords {
  const finding = findingsOf(evidenceId, records.findings).find((item) => item.id === findingId);
  if (!finding) return { findings: [], evidence: [] };
  const row = records.evidence.find((item) => item.id === evidenceId);
  const next = findingsOf(evidenceId, records.findings).find((item) => item.id !== findingId);
  return {
    findings: [without(records, finding, evidenceId, now)],
    evidence: row?.findingId === findingId ? [{ ...row, findingId: next?.id }] : [],
  };
}

/** The findings as they are once this evidence is deleted. */
export function removeEvidence(records: Records, evidenceId: string, now: number): Finding[] {
  return findingsOf(evidenceId, records.findings).map((finding) => without(records, finding, evidenceId, now));
}

/** Findings as an earlier version stored them, whose link may be only on the
    evidence. A finding that needs nothing is returned as it is. */
export function unionStoredLinks<F extends Pick<Finding, "id" | "evidenceIds">>(
  findings: readonly F[],
  evidence: readonly Pick<Evidence, "id" | "findingId">[],
): F[] {
  const stored = new Map<string, string[]>();
  for (const { id, findingId } of evidence) {
    if (findingId) stored.set(findingId, [...(stored.get(findingId) ?? []), id]);
  }
  return findings.map((finding) => {
    const missing = (stored.get(finding.id) ?? []).filter((id) => !finding.evidenceIds.includes(id));
    return missing.length > 0 ? { ...finding, evidenceIds: [...finding.evidenceIds, ...missing] } : finding;
  });
}

function hasFirstLink(row: Evidence, findings: readonly Finding[]): boolean {
  return findingsOf(row.id, findings).some((finding) => finding.id === row.findingId);
}

/** A confirmed finding left without evidence goes back to "new", with the
    reason in its history: a finding without evidence is a draft. */
function without(records: Records, finding: Finding, evidenceId: string, now: number): Finding {
  const next = {
    ...finding,
    evidenceIds: finding.evidenceIds.filter((id) => id !== evidenceId),
    updatedAt: now,
  };
  return leftUnproven(records, evidenceId, finding.id).length > 0
    ? withStatus(next, "new", now, UNPROVEN_NOTE)
    : next;
}
