import { create } from "zustand";
import { DraftingError } from "@/domain/drafting";
import type { ClientReport } from "@/domain/lab";
import type { ReportModel } from "@/domain/report/model";
import { draftSummary } from "@/domain/report/summaryDraft";
import { completeOnce, CompleteOnceError } from "@/lib/ai/completeOnce";
import { getDb } from "@/lib/db/database";
import { now } from "@/lib/time";

/* The tester's part of an investigation's report (summary, author, a draft
   under review) and the drafting runs. Both live outside the Report view:
   leaving the view loses neither text nor an answer still on its way. */

export type ClientReportFields = Omit<ClientReport, "updatedAt">;

export const clientReportOf = (engagementId: string): ClientReportFields => {
  const { summary = "", preparedBy = "", draftedWith, draft } =
    getDb().collection("engagements").get(engagementId)?.clientReport ?? {};
  return { summary, preparedBy, draftedWith, draft };
};

/** Change some of the fields and leave the others as they are stored. */
export function saveClientReport(engagementId: string, part: Partial<ClientReportFields>) {
  const engagements = getDb().collection("engagements");
  const engagement = engagements.get(engagementId);
  if (!engagement) return;
  const next = { ...clientReportOf(engagementId), ...part };
  // An emptied summary is no longer the draft it began as.
  if (!next.summary.trim()) next.draftedWith = undefined;
  const at = now();
  engagements.put({ ...engagement, clientReport: { ...next, updatedAt: at }, updatedAt: at });
}

export type SummaryDraftError = "notReady" | "busy" | "tooLarge" | "cancelled" | "failed";
export type SummaryDraftRun = { phase: "running"; count: number } | { phase: "failed"; error: SummaryDraftError };

const ERRORS: Record<string, SummaryDraftError> = {
  disabled: "notReady",
  engine_not_ready: "notReady",
  busy: "busy",
  context_exceeded: "tooLarge",
  cancelled: "cancelled",
};

function errorOf(caught: unknown): SummaryDraftError {
  const code = caught instanceof CompleteOnceError || caught instanceof DraftingError ? caught.code : "";
  return ERRORS[code] ?? "failed";
}

/** The run of each investigation; a finished one leaves its draft in the
    investigation and no run. */
export const useSummaryRuns = create<{ runs: Record<string, SummaryDraftRun | undefined> }>(() => ({ runs: {} }));
const live = new Map<string, AbortController>();

const setRun = (engagementId: string, run: SummaryDraftRun | undefined) =>
  useSummaryRuns.setState(({ runs }) => ({ runs: { ...runs, [engagementId]: run } }));

export async function startSummaryDraft(engagementId: string, report: ReportModel, language: string): Promise<void> {
  live.get(engagementId)?.abort();
  const controller = new AbortController();
  live.set(engagementId, controller);
  // Whatever arrives after Stop, or after a newer run, is dropped.
  const settle = (then: () => void) => {
    if (live.get(engagementId) !== controller) return;
    live.delete(engagementId);
    then();
  };
  setRun(engagementId, { phase: "running", count: report.findings.length });
  try {
    const draft = await draftSummary(report, { complete: completeOnce, language }, controller.signal);
    settle(() => {
      saveClientReport(engagementId, { draft });
      setRun(engagementId, undefined);
    });
  } catch (caught) {
    settle(() => setRun(engagementId, { phase: "failed", error: errorOf(caught) }));
  }
}

export function stopSummaryDraft(engagementId: string) {
  live.get(engagementId)?.abort();
  live.delete(engagementId);
  setRun(engagementId, { phase: "failed", error: "cancelled" });
}
