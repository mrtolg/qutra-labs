import { extractFacts, factOccursIn, type Fact } from "./facts";
import type { EvidencePack, PackEntry } from "./pack";
import type { Cited, ModelDraft } from "./schema";

/* The review a draft goes through before the tester sees it. Code, not a
   second model, decides what may stand:

   - every description, impact and severity sentence cites evidence labels
     that were in the pack, and each hard fact in it appears in one of the
     entries it cites (the whole record, not only what fit) or among the
     investigation's targets;
   - a CVE id appears in the evidence or in the investigation's dependency
     audit, a CWE id was one of those offered, and an affected item appears
     in the evidence or the targets.

   Rejected identifiers are removed from the structured fields. Prose is
   never rewritten: a flagged sentence stays as written, for the tester to
   edit, remove or mark as checked. */

export const FLAG_KINDS = [
  "no_citation",
  "unknown_label",
  "not_in_evidence",
  "unknown_cve",
  "cwe_not_offered",
  "affected_not_found",
  "advice",
] as const;
export type FlagKind = (typeof FLAG_KINDS)[number];

/** Every kind except `advice`: a remediation sentence may rest on general
    practice rather than on the evidence, and is marked as such. */
export const BLOCKING_FLAG_KINDS: readonly FlagKind[] = FLAG_KINDS.filter((kind) => kind !== "advice");

export function isBlocking(kind: FlagKind): boolean {
  return BLOCKING_FLAG_KINDS.includes(kind);
}

export type DraftField =
  | "title"
  | "severityReason"
  | "description"
  | "impact"
  | "remediation"
  | "affected"
  | "cwe"
  /** A report's executive summary. */
  | "summary"
  /** A retest note's sentences. */
  | "note";

export interface Flag {
  field: DraftField;
  /** The sentence or item within a list field. */
  index?: number;
  kind: FlagKind;
  /** The label, fact or identifier the flag is about. */
  detail?: string;
}

export interface RejectedIdentifier {
  kind: "cve" | "cwe" | "affected";
  value: string;
  field: DraftField;
  index?: number;
}

export interface ReviewContext {
  /** CVE ids from the investigation's dependency audit (OSV). */
  knownCves: ReadonlySet<string>;
  /** The CWE ids offered to the model. */
  allowedCwe: ReadonlySet<string>;
  /** The investigation's targets. */
  targets: readonly string[];
  /** `flagKey`s of flags the tester marked "checked by me". */
  checked?: ReadonlySet<string>;
}

export interface Reviewed {
  /** The draft with rejected CWE ids and affected items removed. */
  draft: ModelDraft;
  /** Open flags. */
  flags: Flag[];
  /** Open flags that stop the draft from being saved. */
  blocking: number;
  /** CVE ids mentioned in the draft that the evidence or the audit backs. */
  cves: string[];
  rejected: RejectedIdentifier[];
  /** Flags the tester marked as checked. */
  checked: Flag[];
}

/** A flag's identity across reviews of the same draft. */
export function flagKey(flag: Flag): string {
  return [flag.field, flag.index ?? "", flag.kind, flag.detail ?? ""].join("|");
}

const CVE_ID = /\bCVE-\d{4}-\d{4,}\b/gi;

const haystack = (entry: PackEntry) => `${entry.title}\n${entry.fullText}`;

interface Checker {
  labels: Map<string, PackEntry>;
  inAnyEvidence: (fact: Fact) => boolean;
  inTargets: (fact: Fact) => boolean;
  cveIsKnown: (id: string) => boolean;
}

function checker(pack: EvidencePack, context: ReviewContext): Checker {
  const labels = new Map(pack.entries.map((entry) => [entry.label, entry]));
  const allEvidence = pack.entries.map(haystack);
  const knownCves = new Set([...context.knownCves].map((id) => id.toUpperCase()));
  const inAnyEvidence = (fact: Fact) => allEvidence.some((text) => factOccursIn(fact, text));
  return {
    labels,
    inAnyEvidence,
    inTargets: (fact) => context.targets.some((target) => factOccursIn(fact, target)),
    cveIsKnown: (id) => knownCves.has(id) || inAnyEvidence({ kind: "cve", value: id }),
  };
}

/** Facts other than CVE ids, which have their own rule. */
const checkableFacts = (text: string) => extractFacts(text).filter((fact) => fact.kind !== "cve");

function citedSentenceFlags(
  sentence: Cited,
  field: DraftField,
  index: number | undefined,
  check: Checker,
): Flag[] {
  const flags: Flag[] = [];
  const cited: PackEntry[] = [];
  for (const label of sentence.cites) {
    const entry = check.labels.get(label);
    if (entry) cited.push(entry);
    else flags.push({ field, index, kind: "unknown_label", detail: label });
  }
  if (sentence.cites.length === 0) {
    flags.push({ field, index, kind: field === "remediation" ? "advice" : "no_citation" });
    return flags;
  }
  // Remediation names what to change to (a fixed version, a new header),
  // which the evidence cannot show, so only its labels are checked.
  if (field === "remediation" || cited.length === 0) return flags;
  const texts = cited.map(haystack);
  for (const fact of checkableFacts(sentence.text)) {
    if (!texts.some((text) => factOccursIn(fact, text)) && !check.inTargets(fact)) {
      flags.push({ field, index, kind: "not_in_evidence", detail: fact.value });
    }
  }
  return flags;
}

/** An affected item stands when it appears as written, or when every fact
    in it does ("10.0.5.12:8080" from a scan of 10.0.5.12 listing 8080/tcp). */
function affectedIsFound(item: string, check: Checker): boolean {
  const whole: Fact = { kind: "quoted", value: item };
  if (check.inAnyEvidence(whole) || check.inTargets(whole)) return true;
  const facts = extractFacts(item);
  return facts.length > 0 && facts.every((fact) => check.inAnyEvidence(fact) || check.inTargets(fact));
}

/** CVE ids in `text`: the ones the evidence or the audit backs, and flags
    for the rest. */
function cveReview(text: string, field: DraftField, index: number | undefined, check: Checker) {
  const known: string[] = [];
  const flags: Flag[] = [];
  const ids = new Set([...text.matchAll(CVE_ID)].map((match) => match[0].toUpperCase()));
  for (const id of ids) {
    if (check.cveIsKnown(id)) known.push(id);
    else flags.push({ field, index, kind: "unknown_cve", detail: id });
  }
  return { known, flags };
}

/** Cited sentences outside a finding draft (a report summary, a retest
    note), by the same rules as a draft's description: each cites, and each
    hard fact or CVE id is in what it cites. */
export function reviewCited(
  sentences: readonly Cited[],
  field: DraftField,
  pack: EvidencePack,
  context: ReviewContext,
): { flags: Flag[]; blocking: number } {
  const check = checker(pack, context);
  const all = sentences.flatMap((sentence, index) => [
    ...citedSentenceFlags(sentence, field, index, check),
    ...cveReview(sentence.text, field, index, check).flags,
  ]);
  const checkedKeys = context.checked ?? new Set<string>();
  const flags = all.filter((flag) => !checkedKeys.has(flagKey(flag)));
  return { flags, blocking: flags.filter((flag) => isBlocking(flag.kind)).length };
}

export function reviewDraft(draft: ModelDraft, pack: EvidencePack, context: ReviewContext): Reviewed {
  const check = checker(pack, context);
  const flags: Flag[] = [];
  const rejected: RejectedIdentifier[] = [];
  const cves: string[] = [];

  const reviewCves = (text: string, field: DraftField, index?: number) => {
    const review = cveReview(text, field, index, check);
    for (const id of review.known) if (!cves.includes(id)) cves.push(id);
    for (const flag of review.flags) {
      flags.push(flag);
      rejected.push({ kind: "cve", value: flag.detail ?? "", field, index });
    }
  };

  for (const fact of checkableFacts(draft.title)) {
    if (!check.inAnyEvidence(fact) && !check.inTargets(fact)) {
      flags.push({ field: "title", kind: "not_in_evidence", detail: fact.value });
    }
  }
  reviewCves(draft.title, "title");

  flags.push(...citedSentenceFlags(draft.severityReason, "severityReason", undefined, check));
  reviewCves(draft.severityReason.text, "severityReason");

  for (const field of ["description", "impact", "remediation"] as const) {
    draft[field].forEach((sentence, index) => {
      flags.push(...citedSentenceFlags(sentence, field, index, check));
      reviewCves(sentence.text, field, index);
    });
  }

  const affected = draft.affected.filter((item, index) => {
    if (affectedIsFound(item, check)) return true;
    flags.push({ field: "affected", index, kind: "affected_not_found", detail: item });
    rejected.push({ kind: "affected", value: item, field: "affected", index });
    return false;
  });

  const cwe = draft.cwe.filter((id, index) => {
    if (context.allowedCwe.has(id)) return true;
    flags.push({ field: "cwe", index, kind: "cwe_not_offered", detail: id });
    rejected.push({ kind: "cwe", value: id, field: "cwe", index });
    return false;
  });

  const checkedKeys = context.checked ?? new Set<string>();
  const open = flags.filter((flag) => !checkedKeys.has(flagKey(flag)));
  return {
    draft: { ...draft, affected, cwe },
    flags: open,
    blocking: open.filter((flag) => isBlocking(flag.kind)).length,
    cves,
    rejected,
    checked: flags.filter((flag) => checkedKeys.has(flagKey(flag))),
  };
}
