import type { Evidence, Finding } from "@/domain/findings";
import type { Target } from "@/domain/lab";
import { setEvidenceFindingLink } from "@/domain/lab/evidenceOps";
import {
  extractFacts,
  factOccursIn,
  flagKey,
  type DraftField,
  type EvidencePack,
  type Flag,
  type ModelDraft,
} from "@/domain/drafting";

/* What the review panel does with a draft between the model's answer and
   the saved finding: the investigation facts the guard needs, the tester's
   edits, and the two-way evidence link on save. Pure, so it is tested
   without the panel. */

export type SentenceField = "severityReason" | "description" | "impact" | "remediation";
export const LIST_FIELDS = ["description", "impact", "remediation"] as const;
export type ListField = (typeof LIST_FIELDS)[number];

const CVE_ID = /\bCVE-\d{4}-\d{4,}\b/gi;

/** A finding the dependency audit made, by its source. */
const fromDependencyAudit = (finding: Finding) => /^(builtin:)?deps$|osv/i.test(finding.sourceTool);

/** CVE ids the investigation's dependency audit reported: from its findings,
    and from audit results saved as evidence. A CVE the audit really reported
    is then not rejected as invented. */
export function knownCvesFor(engagementId: string, findings: Finding[], evidence: Evidence[]): Set<string> {
  const ids = new Set<string>();
  for (const finding of findings) {
    if (finding.engagementId !== engagementId || !fromDependencyAudit(finding)) continue;
    for (const id of finding.cve) ids.add(id.toUpperCase());
  }
  for (const item of evidence) {
    if (item.engagementId !== engagementId || item.source !== "builtin:deps") continue;
    for (const match of item.content.matchAll(CVE_ID)) ids.add(match[0].toUpperCase());
  }
  return ids;
}

export function targetsFor(engagementId: string, targets: Target[]): string[] {
  const values = targets
    .filter((target) => target.engagementId === engagementId)
    .flatMap((target) => [target.raw, target.normalized])
    .filter(Boolean);
  return [...new Set(values)];
}

export function sentenceAt(draft: ModelDraft, field: SentenceField, index?: number) {
  return field === "severityReason" ? draft.severityReason : draft[field][index ?? 0];
}

export function editSentence(draft: ModelDraft, field: SentenceField, index: number | undefined, text: string): ModelDraft {
  if (field === "severityReason") return { ...draft, severityReason: { ...draft.severityReason, text } };
  return { ...draft, [field]: draft[field].map((s, i) => (i === index ? { ...s, text } : s)) };
}

/** Remove one sentence. Its flags go with it; the "checked" marks of the
    sentences after it move up with them, since a flag's key holds its index. */
export function removeSentence(
  draft: ModelDraft,
  checked: ReadonlySet<string>,
  field: ListField,
  index: number,
): { draft: ModelDraft; checked: Set<string> } {
  const next = new Set<string>();
  for (const key of checked) {
    const [keyField, keyIndex, ...rest] = key.split("|");
    if (keyField !== field || keyIndex === "") {
      next.add(key);
      continue;
    }
    const at = Number(keyIndex);
    if (at === index) continue;
    next.add([keyField, at > index ? at - 1 : at, ...rest].join("|"));
  }
  return { draft: { ...draft, [field]: draft[field].filter((_, i) => i !== index) }, checked: next };
}

export function flagsAt(flags: readonly Flag[], field: DraftField, index?: number): Flag[] {
  return flags.filter((flag) => flag.field === field && flag.index === index);
}

export const keysOf = (flags: readonly Flag[]) => flags.map(flagKey);

/** Labels of the entries, other than the cited ones, where a flagged fact
    does appear: "found in E3, not in the cited E2". */
export function foundElsewhere(pack: EvidencePack, detail: string, sentence: string, cites: readonly string[]): string[] {
  const fact = extractFacts(sentence).find((f) => f.value === detail) ?? { kind: "quoted" as const, value: detail };
  return pack.entries
    .filter((entry) => !cites.includes(entry.label))
    .filter((entry) => factOccursIn(fact, `${entry.title}\n${entry.fullText}`))
    .map((entry) => entry.label);
}

/** The finding, and every cited evidence record pointing at it. Evidence is
    linked by its `findingId`, and every finding's `evidenceIds` mirror is
    rebuilt from that, so evidence moved from another finding leaves it too. */
export function linkDraftedFinding(
  finding: Finding,
  findings: Finding[],
  evidence: Evidence[],
  at: number,
): { findings: Finding[]; evidence: Evidence[] } {
  let state = { findings: [...findings.filter((f) => f.id !== finding.id), finding], evidence };
  for (const id of finding.evidenceIds) {
    if (!state.evidence.some((item) => item.id === id)) continue;
    state = setEvidenceFindingLink(state.findings, state.evidence, id, finding.id, at);
  }
  const touched = new Set([finding.id, ...evidence.filter((e) => finding.evidenceIds.includes(e.id)).map((e) => e.findingId)]);
  return {
    findings: state.findings.filter((f) => touched.has(f.id)),
    evidence: state.evidence.filter((e) => finding.evidenceIds.includes(e.id)),
  };
}
