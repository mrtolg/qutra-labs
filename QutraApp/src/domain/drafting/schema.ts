import { z } from "zod";
import { Severity } from "@/domain/findings";

/* The answer a local model gives for a finding draft. The zod schema checks
   what came back; `draftJsonSchema` is the same contract in JSON Schema,
   which the engine turns into a grammar so the model can only write this
   shape. Whether the content is true is the guard's job, not the schema's. */

export const MAX_TITLE_CHARS = 120;
export const MAX_DESCRIPTION_SENTENCES = 6;
export const MAX_IMPACT_SENTENCES = 4;
export const MAX_REMEDIATION_SENTENCES = 6;
export const MAX_AFFECTED_ITEMS = 20;
/** Room for one evidence entry's facts, and no more. */
const MAX_SENTENCE_CHARS = 600;
const MAX_CITES = 8;

const LABEL_PATTERN = "^E[1-9][0-9]*$";
const CWE_PATTERN = "^CWE-[1-9][0-9]*$";

export const CitedSchema = z.object({
  text: z.string().min(1).max(MAX_SENTENCE_CHARS),
  cites: z.array(z.string().regex(new RegExp(LABEL_PATTERN))).max(MAX_CITES),
});
export type Cited = z.infer<typeof CitedSchema>;

export const ModelDraftSchema = z.object({
  title: z.string().min(1).max(MAX_TITLE_CHARS),
  severity: Severity,
  severityReason: CitedSchema,
  description: z.array(CitedSchema).min(1).max(MAX_DESCRIPTION_SENTENCES),
  impact: z.array(CitedSchema).max(MAX_IMPACT_SENTENCES),
  remediation: z.array(CitedSchema).min(1).max(MAX_REMEDIATION_SENTENCES),
  affected: z.array(z.string().min(1).max(300)).max(MAX_AFFECTED_ITEMS),
  cwe: z.array(z.string().regex(new RegExp(CWE_PATTERN))),
});
export type ModelDraft = z.infer<typeof ModelDraftSchema>;

export type ParsedDraft =
  | { ok: true; draft: ModelDraft }
  | { ok: false; reason: "not_json" | "wrong_shape" };

/** " (E2)" or " (E1, E3)" at the end of a sentence, before or after its
    full stop. The labels belong in `cites`; a model sometimes writes them
    into the text as well, and the panel would show them twice. */
const TRAILING_LABELS = /\s*\((?:E[1-9][0-9]*\s*[,;]?\s*)+\)(?=\s*[.!?]?\s*$)/;

function withoutTrailingLabels(sentence: Cited): Cited {
  const text = sentence.text.replace(TRAILING_LABELS, "").trimEnd();
  return text ? { ...sentence, text } : sentence;
}

export function parseModelDraft(text: string): ParsedDraft {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, reason: "not_json" };
  }
  const parsed = ModelDraftSchema.safeParse(value);
  if (!parsed.success) return { ok: false, reason: "wrong_shape" };
  const draft = parsed.data;
  return {
    ok: true,
    draft: {
      ...draft,
      severityReason: withoutTrailingLabels(draft.severityReason),
      description: draft.description.map(withoutTrailingLabels),
      impact: draft.impact.map(withoutTrailingLabels),
      remediation: draft.remediation.map(withoutTrailingLabels),
    },
  };
}

const citedJson = {
  type: "object",
  properties: {
    text: { type: "string", minLength: 1, maxLength: MAX_SENTENCE_CHARS },
    cites: {
      type: "array",
      items: { type: "string", pattern: LABEL_PATTERN },
      maxItems: MAX_CITES,
    },
  },
  required: ["text", "cites"],
  additionalProperties: false,
};

const sentences = (minItems: number, maxItems: number) => ({
  type: "array",
  items: citedJson,
  minItems,
  maxItems,
});

/** The JSON Schema sent with the turn. `cweCandidates` are the only CWE ids
    the model may choose; with none, `cwe` must stay empty. */
export function draftJsonSchema(cweCandidates: readonly string[]): object {
  const cwe =
    cweCandidates.length > 0
      ? {
          type: "array",
          items: { type: "string", enum: [...cweCandidates] },
          maxItems: cweCandidates.length,
        }
      : { type: "array", items: { type: "string", pattern: CWE_PATTERN }, maxItems: 0 };
  return {
    type: "object",
    properties: {
      title: { type: "string", minLength: 1, maxLength: MAX_TITLE_CHARS },
      severity: { type: "string", enum: [...Severity.options] },
      severityReason: citedJson,
      description: sentences(1, MAX_DESCRIPTION_SENTENCES),
      impact: sentences(0, MAX_IMPACT_SENTENCES),
      remediation: sentences(1, MAX_REMEDIATION_SENTENCES),
      affected: {
        type: "array",
        items: { type: "string", minLength: 1, maxLength: 300 },
        maxItems: MAX_AFFECTED_ITEMS,
      },
      cwe,
    },
    required: ["title", "severity", "severityReason", "description", "impact", "remediation", "affected", "cwe"],
    additionalProperties: false,
  };
}
