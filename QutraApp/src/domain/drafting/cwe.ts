import { z } from "zod";

/* CWE candidates for a draft. The model may only choose among the few ids
   offered here, so a weakness it was never shown cannot reach a finding.

   The catalog (`cweCatalog.json`: id, name, short description) is loaded
   lazily and is optional: until it is bundled, no candidates are offered
   and a draft's `cwe` stays empty. Ranking is plain keyword overlap: no
   model, nothing to explain beyond "these words appear in both". */

export const CweEntrySchema = z.object({
  id: z.string().regex(/^CWE-[1-9]\d*$/),
  name: z.string().min(1),
  description: z.string(),
});
export type CweEntry = z.infer<typeof CweEntrySchema>;

export const CweCatalogSchema = z.array(CweEntrySchema);

// A glob rather than an import, so the build does not fail while the file
// is absent.
const catalogFiles = import.meta.glob<{ default: unknown }>("./cweCatalog.json");

let loading: Promise<CweEntry[]> | null = null;

export function loadCweCatalog(): Promise<CweEntry[]> {
  loading ??= (async () => {
    const load = Object.values(catalogFiles)[0];
    if (!load) return [];
    return CweCatalogSchema.parse((await load()).default);
  })();
  return loading;
}

const STOPWORDS = new Set(
  (
    "the and for with that this from are was were not into when which use used uses using can may its " +
    "other than such product products software does data through over under before after also been " +
    "being has have had will would could should their there these those then them they any all some " +
    "more most only own same both each few because while where what who how why out off about against"
  ).split(" "),
);

function words(text: string): Set<string> {
  const found = new Set<string>();
  for (const word of text.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (word.length >= 3 && !STOPWORDS.has(word)) found.add(word);
  }
  return found;
}

const NAME_WEIGHT = 3;
const DESCRIPTION_WEIGHT = 1;

const idNumber = (id: string) => Number(id.slice("CWE-".length));

/** The `k` catalog entries whose names and descriptions share the most
    words with the evidence. Entries sharing nothing are never offered. */
export function rankCwe(packText: string, catalog: readonly CweEntry[], k = 8): CweEntry[] {
  const evidenceWords = words(packText);
  const overlap = (text: string) => [...words(text)].filter((word) => evidenceWords.has(word)).length;
  return catalog
    .map((entry) => ({
      entry,
      score: NAME_WEIGHT * overlap(entry.name) + DESCRIPTION_WEIGHT * overlap(entry.description),
    }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || idNumber(a.entry.id) - idNumber(b.entry.id))
    .slice(0, k)
    .map(({ entry }) => entry);
}
