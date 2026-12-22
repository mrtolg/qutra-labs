import type { Evidence } from "@/domain/findings";
import type { Engagement } from "@/domain/lab";

/* The number of a piece of evidence (E1, E2, …).

   Evidence is numbered per investigation, from 1, in the order it was added.
   Records are only ever appended, so nothing has to be stored for that to
   hold until one is removed. At a removal the numbers in use are written to
   the records that stay, and the highest number ever given to the
   investigation: the removed number leaves a gap and is never given again,
   because a report already sent may still cite it. */

/** The number of each of the investigation's evidence records, by id. */
export function evidenceNumbers(
  engagement: Pick<Engagement, "id" | "lastEvidenceNumber">,
  evidence: readonly Evidence[],
): Map<string, number> {
  const own = evidence.filter((item) => item.engagementId === engagement.id);
  let last = Math.max(engagement.lastEvidenceNumber ?? 0, ...own.map((item) => item.number ?? 0));
  const given = new Set<number>();
  return new Map(
    own.map((item) => {
      // Merging a backup can bring a second record with a number in use.
      const number = item.number && !given.has(item.number) ? item.number : ++last;
      given.add(number);
      return [item.id, number];
    }),
  );
}

/** What has to be stored when one record is removed, for every other number
    to stay as it is: the records whose stored number is missing or was in
    use, and the highest number given so far. */
export function numbersAfterRemoval(
  engagement: Pick<Engagement, "id" | "lastEvidenceNumber">,
  evidence: readonly Evidence[],
  id: string,
): { evidence: Evidence[]; lastEvidenceNumber: number } {
  const numbers = evidenceNumbers(engagement, evidence);
  return {
    evidence: evidence
      .filter((item) => item.id !== id && numbers.has(item.id) && item.number !== numbers.get(item.id))
      .map((item) => ({ ...item, number: numbers.get(item.id) })),
    lastEvidenceNumber: Math.max(engagement.lastEvidenceNumber ?? 0, ...numbers.values()),
  };
}
