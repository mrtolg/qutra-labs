import type { Evidence, Finding, FindingStatus } from "@/domain/findings";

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

/** The findings a report holds, and how many each rule left out. A draft
    (a finding no evidence points at) never goes in; a dismissed draft
    counts once, as a draft. */
export function selectReportFindings(
  findings: readonly Finding[],
  evidence: readonly Evidence[],
  options: ReportOptions,
): { included: Finding[]; drafts: number; dismissed: number } {
  const proven = new Set(evidence.map((item) => item.findingId).filter(Boolean));
  let drafts = 0;
  let dismissed = 0;
  const included = findings.filter((finding) => {
    if (!proven.has(finding.id)) {
      drafts += 1;
      return false;
    }
    if (!options.includeDismissed && DISMISSED.has(finding.status)) {
      dismissed += 1;
      return false;
    }
    return true;
  });
  return { included, drafts, dismissed };
}
