import type { RetestCheck } from "@/domain/findings";

/* Small rules for what a retest writes: the new evidence's title, and
   whether a check that did not succeed was refused by a gate or failed. */

const DATE_SUFFIX = / · \d{4}-\d{2}-\d{2}$/;

const MAX_TITLE = 160;

const calendarDay = (at: number) => {
  const day = new Date(at);
  const two = (part: number) => String(part).padStart(2, "0");
  return `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`;
};

/** The previous evidence's title with the retest's date, replacing the
    date an earlier retest added, so titles do not grow with each retest. */
export function retestEvidenceTitle(previousTitle: string, at: number): string {
  const suffix = ` · ${calendarDay(at)}`;
  return previousTitle.replace(DATE_SUFFIX, "").slice(0, MAX_TITLE - suffix.length) + suffix;
}

/** Codes from a gate that stopped the check before it reached anything:
    Private Lab consent, the scope, and a program or file that is no longer
    what was verified. */
const REFUSALS = new Set([
  "consent_required",
  "consent_revoked",
  "private_tools_consent_required",
  "no_scope",
  "excluded",
  "out_of_scope",
  "outside_window",
  "no_acknowledgment",
  "tool_identity_changed",
  "tool_disabled",
  "tool_not_installed",
  "tool_path_missing",
  "file_changed",
]);

export function checkStateFor(errorCode: string): Exclude<RetestCheck["state"], "ok"> {
  return REFUSALS.has(errorCode) || errorCode.startsWith("scope_") ? "refused" : "failed";
}
