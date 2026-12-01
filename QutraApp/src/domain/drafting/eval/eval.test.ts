import { describe, expect, it } from "vitest";
import { BLOCKING_FLAG_KINDS, reviewDraft } from "../guard";
import { packEvidence } from "../pack";
import { parseModelDraft } from "../schema";
import { EVAL_CASES } from "./cases";
import { EVAL_CONTEXT, EVAL_EVIDENCE } from "./evidence";

const pack = packEvidence(EVAL_EVIDENCE);

describe("recorded answers", () => {
  it.each(EVAL_CASES.map((c) => [c.name, c] as const))("%s", (_name, evalCase) => {
    const parsed = parseModelDraft(evalCase.answer);
    if (evalCase.expected === "invalid") {
      expect(parsed.ok).toBe(false);
      return;
    }
    if (!parsed.ok) throw new Error(`answer did not parse: ${parsed.reason}`);
    const reviewed = reviewDraft(parsed.draft, pack, EVAL_CONTEXT);
    expect(reviewed.flags.map((f) => [f.field, f.index, f.kind, f.detail])).toEqual(
      evalCase.expected.map(([field, index, kind, detail]) => [field, index, kind, detail]),
    );
    if (evalCase.cves) expect(reviewed.cves).toEqual(evalCase.cves);
  });

  it("covers every blocking flag kind", () => {
    const raised = new Set(
      EVAL_CASES.flatMap((c) => (c.expected === "invalid" ? [] : c.expected.map(([, , kind]) => kind))),
    );
    for (const kind of BLOCKING_FLAG_KINDS) expect(raised, kind).toContain(kind);
  });

  it("has twelve cases", () => {
    expect(EVAL_CASES).toHaveLength(12);
  });
});
