import type { Finding, Retest } from "@/domain/findings";

/** A finding's latest retest, as the report shows it. */
export interface RetestResult extends Pick<Retest, "findingId" | "outcome" | "at" | "note" | "before" | "after"> {
  findingTitle: string;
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
): RetestResult[] {
  return findings.flatMap(({ id, title }) => {
    const retest = latestRetest(id, retests);
    if (!retest) return [];
    const { outcome, at, note, before, after } = retest;
    return [{ findingId: id, findingTitle: title, outcome, at, note, before, after }];
  });
}
