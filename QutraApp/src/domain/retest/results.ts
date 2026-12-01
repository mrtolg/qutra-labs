import type { Evidence, Finding, Retest, RetestOutcome } from "@/domain/findings";

/* Retest results as the report shows them: per finding, its latest retest
   with the evidence before and after by title and full SHA-256. Evidence
   the tester keeps out of the report is left out here too. Plain data, so
   any report format renders it the same way. */

export interface RetestEvidenceRef {
  id: string;
  /** The evidence's title, or its id when it has since been deleted. */
  title: string;
  /** The full SHA-256, or "" when none is known (a link, or deleted). */
  sha256: string;
  /** Evidence marked sensitive: a report may withhold it. */
  sensitive: boolean;
}

export interface RetestResult {
  findingId: string;
  findingTitle: string;
  retestId: string;
  outcome: RetestOutcome;
  at: number;
  note: string;
  before: RetestEvidenceRef[];
  after: RetestEvidenceRef[];
}

/** The finding's most recent retest. */
export function latestRetest(findingId: string, retests: readonly Retest[]): Retest | undefined {
  let latest: Retest | undefined;
  for (const retest of retests) {
    if (retest.findingId !== findingId) continue;
    if (!latest || retest.at > latest.at || (retest.at === latest.at && retest.createdAt > latest.createdAt)) latest = retest;
  }
  return latest;
}

/** The latest retest of each finding that has one, in the order the
    findings are given. */
export function retestResults(
  findings: readonly Pick<Finding, "id" | "title">[],
  retests: readonly Retest[],
  evidence: readonly Evidence[],
): RetestResult[] {
  const byId = new Map(evidence.map((item) => [item.id, item]));
  const refs = (ids: readonly string[]): RetestEvidenceRef[] =>
    ids.flatMap((id) => {
      const item = byId.get(id);
      if (!item) return [{ id, title: id, sha256: "", sensitive: false }];
      if (!item.includeInReport) return [];
      return [{ id, title: item.title, sha256: item.sha256, sensitive: item.sensitivity === "sensitive" }];
    });
  return findings.flatMap((finding) => {
    const retest = latestRetest(finding.id, retests);
    if (!retest) return [];
    return [
      {
        findingId: finding.id,
        findingTitle: finding.title,
        retestId: retest.id,
        outcome: retest.outcome,
        at: retest.at,
        note: retest.note,
        before: refs(retest.before),
        after: refs(retest.after),
      },
    ];
  });
}
