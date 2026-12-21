import { FindingStatus, type Evidence, type Finding } from "@/domain/findings";
import { hasEvidence } from "@/domain/lab/evidenceLinks";

/* The draft rule (spec 2026-10-07 §4.6, D6). A finding without evidence is a
   draft: it shows "Taslak · kanıt yok", cannot be confirmed, and stays out of
   a report. Lab-only. */

export const FINDING_STATUSES: readonly FindingStatus[] = FindingStatus.options;

export function isDraft(finding: Pick<Finding, "evidenceIds">, evidence: readonly Evidence[]): boolean {
  return !hasEvidence(finding, evidence);
}

/** Whether a finding may not move to `status`: confirming needs evidence. */
export function statusBlocked(status: FindingStatus, draft: boolean): boolean {
  return draft && status === "confirmed";
}
