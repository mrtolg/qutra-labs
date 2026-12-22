import type { Evidence, Finding, FindingStatus } from "@/domain/findings";
import { evidenceOf } from "@/domain/lab/evidenceLinks";

export interface ReportOptions {
  /** False positives, duplicates and findings out of scope. */
  includeDismissed: boolean;
  /** Mask locations, folder paths and sensitive evidence. */
  mask: boolean;
}

export const DEFAULT_REPORT_OPTIONS: ReportOptions = {
  includeDismissed: false,
  mask: true,
};

/** Statuses that say a finding does not stand. */
export const DISMISSED: ReadonlySet<FindingStatus> = new Set<FindingStatus>([
  "false_positive",
  "duplicate",
  "out_of_scope",
]);

/** The findings a report holds, and those each rule left out. A draft (a
    finding without evidence) never goes in; a dismissed draft is listed
    once, as a draft. */
export function selectReportFindings(
  findings: readonly Finding[],
  evidence: readonly Evidence[],
  options: ReportOptions,
): { included: Finding[]; drafts: Finding[]; dismissed: Finding[] } {
  const drafts: Finding[] = [];
  const dismissed: Finding[] = [];
  const included = findings.filter((finding) => {
    if (evidenceOf(finding, evidence).length === 0) {
      drafts.push(finding);
      return false;
    }
    if (!options.includeDismissed && DISMISSED.has(finding.status)) {
      dismissed.push(finding);
      return false;
    }
    return true;
  });
  return { included, drafts, dismissed };
}
