import type { Evidence } from "@/domain/findings";
import type { Engagement } from "@/domain/lab";

/* The number on an evidence marker (E1, E2, …).

   Evidence is numbered per investigation, from 1, in the order it was added.
   Records are only ever appended, so nothing has to be stored for that to
   hold until one is removed. At a removal the numbers in use are written to
   the records that stay, and the highest number ever given to the
   investigation: the removed number leaves a gap and is never given again,
   because a finding's text may still cite it. */

/** The number of each of the investigation's evidence records, by id. No two
    share one: where two have the same number stored, the first keeps it. */
export function evidenceNumbers(
  engagement: Pick<Engagement, "id" | "lastEvidenceNumber">,
  evidence: readonly Evidence[],
): Map<string, number> {
  const own = evidence.filter((item) => item.engagementId === engagement.id);
  let last = Math.max(engagement.lastEvidenceNumber ?? 0, ...own.map((item) => item.number ?? 0));
  const taken = new Set<number>();
  return new Map(
    own.map((item) => {
      const number = item.number !== undefined && !taken.has(item.number) ? item.number : ++last;
      taken.add(number);
      return [item.id, number];
    }),
  );
}

interface NumberedRecords {
  engagements: readonly Engagement[];
  evidence: readonly Evidence[];
}

const byId = <T extends { id: string }>(here: readonly T[], backup: readonly T[]): T[] => [
  ...new Map([...here, ...backup].map((item) => [item.id, item])).values(),
];

/** The records here with a backup's merged in: a record both have is the
    backup's version. Every number here stays, because findings cite it. A
    record that comes with a number in use here gets a new one. */
export function mergeEvidence(
  here: NumberedRecords,
  backup: NumberedRecords,
): { engagements: Engagement[]; evidence: Evidence[] } {
  const evidence = byId(here.evidence, backup.evidence);
  const stored = new Map<string, number>();
  const engagements = byId(here.engagements, backup.engagements).map((engagement) => {
    const sides = [here, backup].map((side) => ({
      last: side.engagements.find((item) => item.id === engagement.id)?.lastEvidenceNumber ?? 0,
      evidence: side.evidence,
    }));
    const [mine, theirs] = sides.map((side) =>
      evidenceNumbers({ id: engagement.id, lastEvidenceNumber: side.last }, side.evidence),
    ) as [Map<string, number>, Map<string, number>];
    if (mine.size === 0 || theirs.size === 0) {
      const last = Math.max(...sides.map((side) => side.last));
      return last > 0 ? { ...engagement, lastEvidenceNumber: last } : engagement;
    }
    const numbers = evidenceNumbers(
      { id: engagement.id, lastEvidenceNumber: Math.max(...sides.map((side) => side.last)) },
      evidence.map((item) => ({ ...item, number: mine.get(item.id) ?? theirs.get(item.id) })),
    );
    for (const [id, number] of numbers) stored.set(id, number);
    const last = Math.max(...sides.map((side) => side.last), ...numbers.values());
    return { ...engagement, lastEvidenceNumber: last };
  });
  return {
    engagements,
    evidence: evidence.map((item) =>
      stored.has(item.id) ? { ...item, number: stored.get(item.id) } : item,
    ),
  };
}

/** What has to be stored when one record is removed, for every other number
    to stay as it is: the records whose number was not stored, and the highest
    number given so far. */
export function numbersAfterRemoval(
  engagement: Pick<Engagement, "id" | "lastEvidenceNumber">,
  evidence: readonly Evidence[],
  id: string,
): { evidence: Evidence[]; lastEvidenceNumber: number } {
  const numbers = evidenceNumbers(engagement, evidence);
  return {
    evidence: evidence
      .filter((item) => item.id !== id && numbers.has(item.id) && numbers.get(item.id) !== item.number)
      .map((item) => ({ ...item, number: numbers.get(item.id) })),
    lastEvidenceNumber: Math.max(engagement.lastEvidenceNumber ?? 0, ...numbers.values()),
  };
}

export interface Citation {
  numbers: number[];
}

const CITATION = /\[(E[1-9]\d*(?:\s*,\s*E[1-9]\d*)*)\]/g;

/** A finding's text with its citations taken out: "The panel opens. [E1]"
    is the sentence, then a citation of evidence 1. */
export function splitCitations(text: string): (string | Citation)[] {
  const parts: (string | Citation)[] = [];
  let from = 0;
  for (const match of text.matchAll(CITATION)) {
    if (match.index > from) parts.push(text.slice(from, match.index));
    parts.push({ numbers: match[1]!.split(",").map((label) => Number(label.trim().slice(1))) });
    from = match.index + match[0].length;
  }
  if (from < text.length) parts.push(text.slice(from));
  return parts;
}
