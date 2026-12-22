import { useEffect, useMemo, useRef, useState } from "react";
import { Paperclip, Play, RotateCcw } from "lucide-react";
import { Dialog } from "@/components/ui/Dialog";
import type { Evidence, RetestDraft } from "@/domain/findings";
import { evidenceNumbers } from "@/domain/lab/evidenceNumbers";
import { evidenceFromText } from "@/domain/lab/evidenceOps";
import {
  beforeIds,
  latestRetest,
  planRetest,
  retestEvidenceTitle,
  statusAfterRetest,
  volatilePatterns,
  type FileRunFacts,
  type RetestPlan,
} from "@/domain/retest";
import { getDb, useCollection } from "@/lib/db/database";
import { builtinTools } from "@/lib/builtinTools";
import { externalTools } from "@/lib/externalTools";
import { investigationFiles, type InvestigationFile } from "@/lib/investigationFiles";
import { now } from "@/lib/time";
import { useUi } from "@/state/ui";
import { targetsFor } from "@/features/drafting/review";
import { findingStatusLabel } from "@/features/lab/labels";
import { CheckCard, checkLabel, type CheckPhase } from "./CheckCard";
import { checkDeps, volatileLabels } from "./checkDeps";
import { EvidenceNumber } from "./EvidenceNumber";
import { useT, type RetestKey } from "./i18n";
import { LastRetest } from "./LastRetest";
import { NoteDraft } from "./NoteDraft";
import { OutcomeFields } from "./OutcomeFields";
import { restoreCheck, runPlannedCheck } from "./runCheck";
import { keepRetestEvidence, recordRetest } from "./save";
import { hasContent, useRetestDraft } from "./useRetestDraft";
import "./retest.css";

/* The retest of one finding: the checks behind its evidence run again
   through the same gates, each new output kept as evidence and shown
   against the old one; evidence that cannot run again is said to be so,
   and the tester attaches new evidence by hand. The tester chooses the
   outcome; recording it saves the retest and moves the finding's status.
   Until then everything is kept as a draft, so the panel can be closed
   and opened again at any point. */

interface Loaded {
  plan: RetestPlan;
  files: InvestigationFile[];
}

/** What the desktop side knows about the investigation's program runs and
    files. The browser build has neither, and a refusal (Private Lab off)
    leaves them empty: that evidence then shows as not replayable. */
async function loadRunsAndFiles(engagementId: string): Promise<{ runs: Map<string, FileRunFacts>; files: InvestigationFile[] }> {
  if (!externalTools.available()) return { runs: new Map(), files: [] };
  const [runs, files] = await Promise.all([
    externalTools.runInputs(engagementId).catch(() => new Map<string, FileRunFacts>()),
    investigationFiles.list(engagementId).catch(() => [] as InvestigationFile[]),
  ]);
  return { runs, files };
}

export function RetestPanel({ findingId, onClose }: { findingId: string; onClose: () => void }) {
  const { t, locale } = useT();
  const toast = useUi((s) => s.toast);
  const findings = useCollection("findings");
  const evidence = useCollection("evidence");
  const engagements = useCollection("engagements");
  const scopes = useCollection("authorizationScopes");
  const retests = useCollection("retests");

  const finding = findings.find((f) => f.id === findingId);
  const engagementId = finding?.engagementId ?? "";
  const engagement = engagements.find((e) => e.id === engagementId);
  const scope = engagement?.scopeId ? scopes.find((s) => s.id === engagement.scopeId) : undefined;
  const last = latestRetest(findingId, retests);
  const numbers = evidenceNumbers(engagement ?? { id: engagementId }, evidence);

  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [phases, setPhases] = useState<Record<string, CheckPhase>>({});
  const [running, setRunning] = useState<{ done: number; count: number } | null>(null);
  const { saved: draft, update, clear } = useRetestDraft(findingId);
  const { outcome, note = "", evidenceText = "", checks: ran = {}, attached = [] } = draft ?? {};
  /** Started before the panel was opened this time. */
  const [resumed, setResumed] = useState(() => Boolean(draft && hasContent(draft)));
  /** What "Start over" cleared, until something new is entered. */
  const [dropped, setDropped] = useState<RetestDraft | null>(null);
  const [failure, setFailure] = useState<RetestKey | null>(null);
  /** Counts the times the retest was started over, to plan it again. */
  const [round, setRound] = useState(0);
  const [saving, setSaving] = useState(false);
  const [attaching, setAttaching] = useState(false);
  const closed = useRef(false);
  /** The built-in request in flight, stopped when the panel closes. */
  const request = useRef<string | null>(null);

  useEffect(() => {
    closed.current = false;
    if (!engagementId) return;
    let live = true;
    void loadRunsAndFiles(engagementId).then(async ({ runs, files }) => {
      const all = getDb().collection("evidence");
      const kept = getDb().collection("retestDrafts").get(findingId);
      // Evidence this retest added is compared, not replayed.
      const owner = getDb().collection("findings").get(findingId);
      const plan = planRetest(owner ?? { evidenceIds: [] }, all.getAll().filter((item) => !kept?.collected.includes(item.id)), runs);
      const results = await Promise.all(
        plan.checks.flatMap((planned) => {
          const earlier = kept?.checks[planned.key];
          if (!earlier) return [];
          return [restoreCheck(planned, earlier.check, all.get(earlier.evidenceId ?? ""), externalTools).then((result) => [planned.key, { phase: "done", result }] as const)];
        }),
      );
      if (!live) return;
      setPhases(Object.fromEntries(results));
      setLoaded({ plan, files });
    });
    return () => {
      live = false;
      closed.current = true;
      if (request.current) void builtinTools.cancel(request.current);
    };
  }, [engagementId, findingId, round]);

  const labels = useMemo(() => volatileLabels(t), [t]);
  const volatileFor = useMemo(
    () => ({
      http: volatilePatterns("http", labels),
      tls: volatilePatterns("tls", labels),
      rdap: volatilePatterns("rdap", labels),
      file: volatilePatterns("file", labels),
    }),
    [labels],
  );

  const byId = (ids: readonly string[]) =>
    ids.map((id) => evidence.find((item) => item.id === id)).filter((item): item is Evidence => Boolean(item));
  const afterEvidence = byId([...Object.values(ran).flatMap((entry) => entry.evidenceId ?? []), ...attached]);
  const beforeEvidence = loaded ? byId(beforeIds(loaded.plan)) : [];

  const runChecks = async () => {
    if (!loaded || running || !finding) return;
    const base = checkDeps(t);
    const deps = { ...base, newRequestId: (tool: string) => (request.current = base.newRequestId(tool)) };
    const checks = loaded.plan.checks;
    setFailure(null);
    setPhases(Object.fromEntries(checks.map((c) => [c.key, { phase: "waiting" } as CheckPhase])));
    for (const [index, planned] of checks.entries()) {
      if (closed.current) return;
      setRunning({ done: index + 1, count: checks.length });
      setPhases((current) => ({ ...current, [planned.key]: { phase: "running" } }));
      const result = await runPlannedCheck(planned, { engagementId, findingId, scope }, deps);
      request.current = null;
      if (closed.current) return;
      // A second run with the same output adds nothing to the first.
      let evidenceId = getDb().collection("retestDrafts").get(findingId)?.checks[planned.key]?.evidenceId;
      const same = result.after && getDb().collection("evidence").get(evidenceId ?? "")?.sha256 === result.after.sha256;
      if (result.after && !same) {
        try {
          keepRetestEvidence(result.after, now());
          evidenceId = result.after.id;
        } catch {
          setFailure("retest.keepFailed");
        }
      }
      update((current) => ({
        checks: { ...current.checks, [planned.key]: { check: result.check, evidenceId } },
        collected: evidenceId ? [...new Set([...current.collected, evidenceId])] : current.collected,
      }));
      setPhases((current) => ({ ...current, [planned.key]: { phase: "done", result } }));
    }
    setRunning(null);
  };

  const attachManual = async () => {
    const content = evidenceText.trim();
    if (!content || !finding || attaching) return;
    setAttaching(true);
    setFailure(null);
    const at = now();
    try {
      const item = await evidenceFromText({
        engagementId,
        findingId,
        title: retestEvidenceTitle(t("retest.manual.title"), at),
        content,
        now: at,
      });
      keepRetestEvidence(item, at);
      update((current) => ({ attached: [...current.attached, item.id], collected: [...current.collected, item.id], evidenceText: "" }));
    } catch {
      setFailure("retest.keepFailed");
    } finally {
      setAttaching(false);
    }
  };

  const startOver = () => {
    setDropped(draft ?? null);
    clear();
    setPhases({});
    setResumed(false);
    setRound((n) => n + 1);
  };
  const undoStartOver = () => {
    if (dropped) update(dropped);
    setDropped(null);
    setResumed(true);
    setRound((n) => n + 1);
  };
  const undoable = Boolean(dropped && !draft);

  const canRecord = Boolean(finding && loaded && outcome && !running && !saving);

  const record = () => {
    if (!canRecord || !outcome || !loaded) return;
    setSaving(true);
    setFailure(null);
    try {
      recordRetest({
        findingId,
        outcome,
        note,
        before: beforeIds(loaded.plan),
        after: afterEvidence.map((item) => item.id),
        checks: Object.values(ran).map((entry) => entry.check),
        scopeRevision: scope?.revision ?? 0,
        at: now(),
      });
      clear();
      onClose();
      toast({ kind: "success", message: t("retest.recorded", { outcome: t(`retest.outcome.${outcome}` as RetestKey) }) });
    } catch {
      setSaving(false);
      setFailure("retest.recordFailed");
    }
  };

  const hint = running
    ? t("retest.record.waitForChecks")
    : !outcome
      ? t("retest.record.needsOutcome")
      : afterEvidence.length === 0
        ? t("retest.record.noEvidence")
        : "";
  const footer = finding ? (
    <div className="rt-foot">
      <div className="rt-foot__hint">
        <p id="retest-record-hint" role="status">
          {hint}
        </p>
        {failure && (
          <p className="rt-note-error" role="alert">
            {t(failure)}
          </p>
        )}
      </div>
      <button type="button" className="btn btn--ghost" onClick={onClose}>
        {t("retest.close")}
      </button>
      <button type="button" className="btn btn--primary" disabled={!canRecord} aria-describedby="retest-record-hint" onClick={record}>
        {t("retest.record")}
      </button>
    </div>
  ) : undefined;

  return (
    <Dialog open onClose={onClose} title={t("retest.title")} className="retest-dialog" footer={footer}>
      {!finding ? (
        <p className="rt-muted">{t("retest.missing")}</p>
      ) : (
        <div className="rt-body">
          <header className="rt-finding">
            <h3 className="rt-finding__title">{finding.title}</h3>
            <p className="rt-finding__meta">
              <span className="tag-chip">{findingStatusLabel(t, finding.status)}</span>
            </p>
            {last && <LastRetest key={last.id} retest={last} finding={finding} />}
            {(undoable || (resumed && draft)) && (
              // One button for both, so focus stays on it when the other takes its place.
              <p className="rt-finding__meta">
                <span role="status">
                  {undoable || !draft ? t("retest.startedOver") : t("retest.resumed", { date: new Date(draft.at).toLocaleString(locale) })}
                </span>
                <button type="button" className="btn btn--ghost btn--sm" disabled={Boolean(running)} onClick={undoable ? undoStartOver : startOver}>
                  {undoable ? t("action.undo") : t("retest.startOver")}
                </button>
              </p>
            )}
          </header>

          {!loaded ? (
            <p className="rt-muted" role="status">
              {t("retest.loading")}
            </p>
          ) : (
            <>
              <section className="rt-section" aria-labelledby="rt-checks-heading">
                <div className="rt-section__head">
                  <h4 id="rt-checks-heading">{t("retest.checks.heading")}</h4>
                  {loaded.plan.checks.length > 0 && (
                    <button type="button" className="btn btn--secondary btn--sm" disabled={Boolean(running)} onClick={() => void runChecks()}>
                      {Object.keys(phases).length > 0 ? <RotateCcw size={13} aria-hidden /> : <Play size={13} aria-hidden />}{" "}
                      {running
                        ? t("retest.checks.running", running)
                        : Object.keys(phases).length > 0
                          ? t("retest.checks.rerun")
                          : t("retest.checks.run")}
                    </button>
                  )}
                </div>
                {loaded.plan.checks.length === 0 ? (
                  <p className="rt-muted">{t("retest.checks.none")}</p>
                ) : (
                  <>
                    <p className="rt-lead">{t("retest.checks.lead")}</p>
                    <ul className="rt-checks">
                      {loaded.plan.checks.map((planned) => (
                        <CheckCard
                          key={planned.key}
                          planned={planned}
                          label={checkLabel(t, planned, loaded.files)}
                          number={numbers.get(planned.latest.id)}
                          phase={phases[planned.key] ?? { phase: "waiting" }}
                          scope={scope}
                          volatile={planned.replay.kind === "check" ? volatileFor[planned.replay.tool] : volatileFor.file}
                        />
                      ))}
                    </ul>
                  </>
                )}
              </section>

              <section className="rt-section" aria-label={t("retest.manual.label")}>
                {loaded.plan.manual.length > 0 && <h4>{t("retest.manual.heading")}</h4>}
                {loaded.plan.manual.length > 0 && (
                  <ul className="rt-manual" data-testid="retest-manual">
                    {loaded.plan.manual.map(({ evidence: item, reason }) => (
                      <li key={item.id}>
                        <Paperclip size={13} aria-hidden />
                        <span className="rt-manual__title">
                          <EvidenceNumber value={numbers.get(item.id)} /> {item.title}
                        </span>
                        <span className="rt-manual__why">{t(`retest.manual.reason.${reason}` as RetestKey)}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <label className="field">
                  <span>{t("retest.manual.label")}</span>
                  <textarea
                    className="input rt-textarea"
                    value={evidenceText}
                    placeholder={t("retest.manual.hint")}
                    onChange={(event) => update({ evidenceText: event.target.value })}
                  />
                </label>
                <div>
                  <button type="button" className="btn btn--secondary btn--sm" disabled={!evidenceText.trim() || attaching} onClick={() => void attachManual()}>
                    <Paperclip size={13} aria-hidden /> {t("retest.manual.attach")}
                  </button>
                </div>
                {afterEvidence.length > 0 && (
                  <div className="rt-after">
                    <h5>{t("retest.after.heading")}</h5>
                    <ul>
                      {afterEvidence.map((item) => (
                        <li key={item.id}>
                          <EvidenceNumber value={numbers.get(item.id)} /> {item.title}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>

              <section className="rt-section">
                <OutcomeFields
                  legend={t("retest.outcome.legend")}
                  name="retest-outcome"
                  outcome={outcome}
                  note={note}
                  status={finding.status}
                  statusFor={(option) => statusAfterRetest(finding.status, option)}
                  onOutcome={(next) => update({ outcome: next })}
                  onNote={(next) => update({ note: next })}
                />
                <NoteDraft
                  before={beforeEvidence}
                  after={afterEvidence}
                  outcome={outcome}
                  targets={targetsFor(engagementId, getDb().collection("targets").getAll())}
                  numbers={numbers}
                  onUse={(drafted) => update((current) => ({ note: [current.note.trim(), drafted].filter(Boolean).join("\n\n") }))}
                />
              </section>
            </>
          )}
        </div>
      )}
    </Dialog>
  );
}
