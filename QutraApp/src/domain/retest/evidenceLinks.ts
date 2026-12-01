import type { Evidence, Finding } from "@/domain/findings";

/* Which evidence supports a finding, read and written through
   `Finding.evidenceIds`: one piece of evidence can support several. */

type Records = { findings: readonly Finding[]; evidence: readonly Evidence[] };

/** The finding's evidence that still exists, in the order it was attached. */
export function evidenceOf(finding: Pick<Finding, "evidenceIds">, evidence: readonly Evidence[]): Evidence[] {
  return finding.evidenceIds
    .map((id) => evidence.find((item) => item.id === id))
    .filter((item): item is Evidence => item !== undefined);
}

/** The records changed by attaching evidence to a finding, for the caller to save. */
export function link(
  records: Records,
  findingId: string,
  evidenceIds: readonly string[],
  now: number,
): { findings: Finding[]; evidence: Evidence[] } {
  const finding = records.findings.find((item) => item.id === findingId);
  if (!finding) throw new Error("finding_not_found");
  const next = [...new Set([...finding.evidenceIds, ...evidenceIds])];
  return { findings: [{ ...finding, evidenceIds: next, updatedAt: now }], evidence: [] };
}
