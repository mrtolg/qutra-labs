import type { Evidence } from "@/domain/findings";
import type { Engagement } from "@/domain/lab";

/* The number on an evidence marker (E1, E2, …).

   Evidence is numbered per investigation, from 1, in the order it was added.
   Records are only ever appended, so nothing has to be stored for that to
   hold until one is removed. At a removal the numbers in use are written to
   the records that stay, and the highest number ever given to the
   investigation: the removed number leaves a gap and is never given again,
   because a finding's text may still cite it. */

/** The number of each of the investigation's evidence records, by id. */
export function evidenceNumbers(
  engagement: Pick<Engagement, "id" | "lastEvidenceNumber">,
  evidence: readonly Evidence[],
): Map<string, number> {
  const own = evidence.filter((item) => item.engagementId === engagement.id);
  let last = Math.max(engagement.lastEvidenceNumber ?? 0, ...own.map((item) => item.number ?? 0));
  return new Map(own.map((item) => [item.id, item.number ?? ++last]));
}

/** What has to be stored when one record is removed, for every other number
    to stay as it is: the records that had none stored, and the highest
    number given so far. */
export function numbersAfterRemoval(
  engagement: Pick<Engagement, "id" | "lastEvidenceNumber">,
  evidence: readonly Evidence[],
  id: string,
): { evidence: Evidence[]; lastEvidenceNumber: number } {
  const numbers = evidenceNumbers(engagement, evidence);
  return {
    evidence: evidence
      .filter((item) => item.id !== id && item.number === undefined && numbers.has(item.id))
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
