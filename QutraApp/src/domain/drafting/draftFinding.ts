import type { Evidence } from "@/domain/findings";
import type { CompleteOnce } from "@/lib/ai/completeOnce";
import { loadCweCatalog, rankCwe, type CweEntry } from "./cwe";
import { reviewDraft, type Reviewed, type ReviewContext } from "./guard";
import { DEFAULT_BUDGET_CHARS, packEvidence, packText, type EvidencePack } from "./pack";
import { buildDraftPrompt, type DraftPrompt } from "./prompt";
import { parseModelDraft } from "./schema";

/* The whole drafting step behind one call: pack the selected evidence,
   offer CWE candidates, ask the local model once (twice if the first answer
   is not a draft), and review what came back. Errors from the completion
   (busy, not ready, context too large, cancelled ...) pass through as
   `CompleteOnceError`; the two this step adds are `DraftingError`s. */

export const DRAFTING_ERROR_CODES = ["no_evidence", "invalid_json"] as const;
export type DraftingErrorCode = (typeof DRAFTING_ERROR_CODES)[number];

export class DraftingError extends Error {
  constructor(readonly code: DraftingErrorCode) {
    super(code);
    this.name = "DraftingError";
  }
}

export interface DraftFindingContext {
  complete: CompleteOnce;
  /** The language to write in, by its own name. */
  language: string;
  targets: readonly string[];
  /** CVE ids from the investigation's dependency audit. */
  knownCves: ReadonlySet<string>;
  includeSensitive?: boolean;
  budgetChars?: number;
  /** The CWE catalog; loaded on demand when not given. */
  catalog?: readonly CweEntry[];
  onProgress?: (chars: number) => void;
  now?: () => number;
}

export interface DraftFindingResult {
  /** Exactly what was sent, for the panel to show. */
  pack: EvidencePack;
  prompt: DraftPrompt;
  candidates: CweEntry[];
  reviewed: Reviewed;
  /** For reviewing the tester's edits with the same rules. */
  reviewContext: ReviewContext;
  model: string;
  /** Model time across attempts. */
  durationMs: number;
  draftedAt: number;
  attempts: number;
}

const RETRY_NOTE = "Your previous answer was not valid JSON for the schema. Answer again with the JSON object only.";

export async function draftFinding(
  evidence: Evidence[],
  ctx: DraftFindingContext,
  signal?: AbortSignal,
): Promise<DraftFindingResult> {
  const now = ctx.now ?? Date.now;
  const pack = packEvidence(evidence, ctx.budgetChars ?? DEFAULT_BUDGET_CHARS, {
    includeSensitive: ctx.includeSensitive,
  });
  if (pack.entries.length === 0) throw new DraftingError("no_evidence");

  const catalog = ctx.catalog ?? (await loadCweCatalog());
  const candidates = rankCwe(packText(pack), catalog);
  const prompt = buildDraftPrompt(pack, {
    language: ctx.language,
    targetHints: ctx.targets,
    cweCandidates: candidates,
  });

  let durationMs = 0;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const result = await ctx.complete({
      system: prompt.system,
      user: attempt === 1 ? prompt.user : `${prompt.user}\n\n${RETRY_NOTE}`,
      schema: prompt.schema,
      signal,
      onProgress: ctx.onProgress,
    });
    durationMs += result.durationMs;
    const parsed = parseModelDraft(result.text);
    if (!parsed.ok) continue;

    const reviewContext: ReviewContext = {
      knownCves: ctx.knownCves,
      allowedCwe: new Set(candidates.map((candidate) => candidate.id)),
      targets: ctx.targets,
    };
    return {
      pack,
      prompt,
      candidates,
      reviewed: reviewDraft(parsed.draft, pack, reviewContext),
      reviewContext,
      model: result.model,
      durationMs,
      draftedAt: now(),
      attempts: attempt,
    };
  }
  throw new DraftingError("invalid_json");
}
