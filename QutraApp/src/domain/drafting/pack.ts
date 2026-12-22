import type { Evidence } from "@/domain/findings";

/* The evidence a draft is written from, labelled E1, E2 ... and cut to fit
   the local model's context. What `text` holds is exactly what is sent and
   what the review panel shows; `fullText` is kept for the guard, which
   checks facts against the whole record, not only the part that fit. */

export const DEFAULT_BUDGET_CHARS = 16_000;

export interface PackEntry {
  label: string;
  evidenceId: string;
  title: string;
  /** What the model receives. */
  text: string;
  truncated: boolean;
  /** The evidence content, uncut. Never sent. */
  fullText: string;
}

export interface EvidencePack {
  entries: PackEntry[];
  /** Evidence left out of the pack (sensitive items the caller did not include). */
  omitted: number;
}

export interface PackOptions {
  includeSensitive?: boolean;
  /** What a label starts with: "E" for evidence. */
  labelPrefix?: string;
  /** Each item's number in the investigation, for a label that names the same
      evidence everywhere. Counted from 1 without it. */
  numbers?: ReadonlyMap<string, number>;
}

/** What packing reads of an evidence record. */
export type PackItem = Pick<Evidence, "id" | "title" | "content" | "sensitivity">;

const omissionMarker = (count: number) => `\n[… ${count} characters omitted …]\n`;

/** Cut `text` to `limit` characters, keeping its head and its tail. */
function headAndTail(text: string, limit: number): string {
  if (text.length <= limit) return text;
  // The marker's own length depends on the count it reports; a count can
  // only shrink as more is kept, so measuring with the full length is safe.
  const room = limit - omissionMarker(text.length).length;
  if (room <= 0) return text.slice(0, Math.max(limit, 0));
  const head = Math.ceil(room / 2);
  const tail = room - head;
  const omitted = text.length - head - tail;
  return text.slice(0, head) + omissionMarker(omitted) + (tail > 0 ? text.slice(-tail) : "");
}

/** Share `budget` between texts of the given lengths: no text gets more
    than it needs, and what a short text leaves over goes to the longer ones. */
function fairShares(lengths: number[], budget: number): number[] {
  const shares = new Array<number>(lengths.length).fill(0);
  const byLength = lengths.map((length, index) => ({ length, index })).sort((a, b) => a.length - b.length);
  let left = budget;
  byLength.forEach(({ length, index }, position) => {
    const share = Math.floor(left / (byLength.length - position));
    shares[index] = Math.min(length, share);
    left -= shares[index];
  });
  return shares;
}

export function packEvidence(
  items: readonly PackItem[],
  budgetChars = DEFAULT_BUDGET_CHARS,
  options: PackOptions = {},
): EvidencePack {
  const included = items.filter((item) => options.includeSensitive || item.sensitivity !== "sensitive");
  const shares = fairShares(
    included.map((item) => item.content.length),
    budgetChars,
  );
  const entries = included.map((item, index) => {
    const text = headAndTail(item.content, shares[index]);
    return {
      label: `${options.labelPrefix ?? "E"}${options.numbers?.get(item.id) ?? index + 1}`,
      evidenceId: item.id,
      title: item.title,
      text,
      truncated: text !== item.content,
      fullText: item.content,
    };
  });
  return { entries, omitted: items.length - included.length };
}

/** Everything the evidence says, titles included: the text CWE ranking reads. */
export function packText(pack: EvidencePack): string {
  return pack.entries.map((entry) => `${entry.title}\n${entry.fullText}`).join("\n\n");
}
