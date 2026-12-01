import { FindingSchema, type Finding } from "@/domain/findings";
import { manualFinding } from "@/domain/lab/findingsOps";
import { isBlocking, type Reviewed } from "./guard";
import type { EvidencePack } from "./pack";
import type { Cited } from "./schema";

/* A reviewed draft becomes a finding only when nothing blocks it: every
   flagged sentence was edited, removed or marked "checked by me". The
   record says it was drafted by a local model and how much the tester did
   to it. */

export interface AcceptContext {
  id: string;
  engagementId: string;
  now: number;
  /** The model that wrote the draft, as the engine reported it. */
  model: string;
  draftedAt: number;
  /** Whether the tester changed any drafted text. */
  edited: boolean;
}

export class DraftBlockedError extends Error {
  constructor(readonly blocking: number) {
    super(`draft_blocked:${blocking}`);
    this.name = "DraftBlockedError";
  }
}

export function canAccept(reviewed: Reviewed): boolean {
  return reviewed.blocking === 0;
}

const prose = (sentences: Cited[], separator: string) =>
  sentences.map((sentence) => sentence.text.trim()).join(separator);

/** The evidence ids behind every cited label, in pack order. */
function citedEvidenceIds(reviewed: Reviewed, pack: EvidencePack): string[] {
  const { draft } = reviewed;
  const cited = new Set(
    [draft.severityReason, ...draft.description, ...draft.impact, ...draft.remediation].flatMap((s) => s.cites),
  );
  return pack.entries.filter((entry) => cited.has(entry.label)).map((entry) => entry.evidenceId);
}

export function draftToFinding(reviewed: Reviewed, pack: EvidencePack, ctx: AcceptContext): Finding {
  if (!canAccept(reviewed)) throw new DraftBlockedError(reviewed.blocking);
  const { draft } = reviewed;
  const base = manualFinding(
    { title: draft.title, severity: draft.severity, description: prose(draft.description, " ") },
    { id: ctx.id, engagementId: ctx.engagementId, now: ctx.now },
  );
  return FindingSchema.parse({
    ...base,
    impact: prose(draft.impact, " "),
    remediation: prose(draft.remediation, "\n"),
    affectedTargets: draft.affected,
    cwe: draft.cwe,
    cve: reviewed.cves,
    evidenceIds: citedEvidenceIds(reviewed, pack),
    provenance: {
      kind: "model_draft",
      model: ctx.model,
      draftedAt: ctx.draftedAt,
      flagsResolved: reviewed.checked.filter((flag) => isBlocking(flag.kind)).length,
      edited: ctx.edited,
    },
  });
}
