import type { Evidence, Finding } from "@/domain/findings";
import type { Engagement } from "@/domain/lab";

/* How the report reads the links between findings and evidence. One piece of
   evidence can support several findings, and its number belongs to the
   investigation, so it is E3 under each of them and stands once in the
   appendix. */

/** The evidence that supports a finding: the records it lists, and a record
    that names it from before findings listed their own. */
export function evidenceOf(finding: Finding, evidence: readonly Evidence[]): Evidence[] {
  return evidence.filter((item) => finding.evidenceIds.includes(item.id) || item.findingId === finding.id);
}

/** Each record's number, by id: from 1, in the order it was added. */
export function evidenceNumbers(engagement: Pick<Engagement, "id">, evidence: readonly Evidence[]): Map<string, number> {
  const own = evidence.filter((item) => item.engagementId === engagement.id);
  return new Map(own.map((item, index) => [item.id, index + 1]));
}
