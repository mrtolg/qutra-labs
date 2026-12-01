import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, Ban, Cpu, Square } from "lucide-react";
import { Dialog } from "@/components/ui/Dialog";
import { getDb, useCollection } from "@/lib/db/database";
import { LOCALE_NAMES } from "@/lib/i18n";
import { createId } from "@/lib/id";
import { now } from "@/lib/time";
import { useUi } from "@/state/ui";
import { useAssistantUi } from "@/features/assistant/assistantUi";
import {
  draftToFinding,
  reviewDraft,
  type ModelDraft,
  type RejectedIdentifier,
} from "@/domain/drafting";
import { useT, type DraftingTranslate } from "./i18n";
import type { DraftRequest } from "./launch";
import { EvidenceColumn } from "./EvidenceColumn";
import { DraftReview } from "./DraftReview";
import { knownCvesFor, linkDraftedFinding, removeSentence, editSentence, targetsFor, type ListField, type SentenceField } from "./review";
import { useDraftRun, type DraftErrorCode } from "./useDraftRun";
import "./drafting.css";

/* The review panel: the evidence exactly as it was sent on one side, the
   draft on the other, every sentence with the entries it cites and, when
   the guard flagged it, why. Nothing is saved until the tester accepts the
   draft, and a draft with an open blocking flag cannot be accepted. */

const REVIEW_DELAY_MS = 250;

function useDebounced<T>(value: T, delay: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return settled;
}

function useSeconds(since: number | null): number {
  const [at, setAt] = useState(() => Date.now());
  useEffect(() => {
    if (since === null) return;
    setAt(Date.now());
    const timer = window.setInterval(() => setAt(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [since]);
  return since === null ? 0 : Math.max(0, Math.floor((at - since) / 1000));
}

interface Editing {
  draft: ModelDraft;
  checked: Set<string>;
  edited: boolean;
  /** The first review's removed identifiers, kept until saving: a re-review
      of the cleaned draft no longer sees them. */
  removed: RejectedIdentifier[];
}

export function DraftPanel({ request, onClose }: { request: DraftRequest; onClose: () => void }) {
  const { t, locale } = useT();
  const navigate = useNavigate();
  const toast = useUi((s) => s.toast);
  const allEvidence = useCollection("evidence");
  const findings = useCollection("findings");
  const engagementId = request.engagementId;

  const [selected, setSelected] = useState<string[]>(request.evidenceIds);
  const [includeSensitive, setIncludeSensitive] = useState(false);
  const { run, start, cancel } = useDraftRun();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [saving, setSaving] = useState(false);

  const chosen = useMemo(
    () =>
      selected
        .map((id) => allEvidence.find((item) => item.id === id && item.engagementId === engagementId))
        .filter((item): item is NonNullable<typeof item> => Boolean(item)),
    [selected, allEvidence, engagementId],
  );

  const draftFrom = (ids: string[], sensitive: boolean) => {
    const items = ids
      .map((id) => getDb().collection("evidence").get(id))
      .filter((item): item is NonNullable<typeof item> => Boolean(item && item.engagementId === engagementId));
    if (items.length === 0) return;
    setEditing(null);
    start(
      items,
      {
        language: LOCALE_NAMES[locale],
        targets: targetsFor(engagementId, getDb().collection("targets").getAll()),
        knownCves: knownCvesFor(engagementId, getDb().collection("findings").getAll(), getDb().collection("evidence").getAll()),
      },
      sensitive,
    );
  };

  // Draft as soon as the panel opens. No once-only guard: under StrictMode
  // the run's own cleanup cancels the first start, and this starts again.
  useEffect(() => {
    draftFrom(request.evidenceIds, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const result = run?.phase === "ready" ? run.result : null;
  useEffect(() => {
    if (!result) return;
    setEditing({ draft: result.reviewed.draft, checked: new Set(), edited: false, removed: result.reviewed.rejected });
  }, [result]);

  const settledDraft = useDebounced(editing?.draft ?? null, REVIEW_DELAY_MS);
  const reviewed = useMemo(() => {
    if (!result || !editing || !settledDraft) return null;
    return reviewDraft(settledDraft, result.pack, { ...result.reviewContext, checked: editing.checked });
  }, [result, editing, settledDraft]);
  const pendingReview = Boolean(editing && settledDraft !== editing.draft);

  const seconds = useSeconds(run?.phase === "running" ? run.startedAt : null);
  const modelName = result?.model ?? getDb().prefs.get().ollamaModel;
  const running = run?.phase === "running";

  const close = () => {
    cancel();
    onClose();
  };

  const update = (change: (current: Editing) => Editing) =>
    setEditing((current) => (current ? change(current) : current));

  const actions = {
    editText: (field: SentenceField, index: number | undefined, text: string) =>
      update((c) => ({ ...c, draft: editSentence(c.draft, field, index, text), edited: true })),
    remove: (field: ListField, index: number) =>
      update((c) => ({ ...c, ...removeSentence(c.draft, c.checked, field, index), edited: true })),
    setTitle: (title: string) => update((c) => ({ ...c, draft: { ...c.draft, title }, edited: true })),
    setSeverity: (severity: ModelDraft["severity"]) =>
      update((c) => ({ ...c, draft: { ...c.draft, severity }, edited: true })),
    check: (keys: string[], on: boolean) =>
      update((c) => {
        const checked = new Set(c.checked);
        for (const key of keys) {
          if (on) checked.add(key);
          else checked.delete(key);
        }
        return { ...c, checked };
      }),
  };

  const canSave = Boolean(reviewed && result && editing && !pendingReview && reviewed.blocking === 0 && editing.draft.title.trim());

  const save = () => {
    if (!canSave || !reviewed || !result || !editing || saving) return;
    setSaving(true);
    try {
      const at = now();
      const finding = draftToFinding(reviewed, result.pack, {
        id: createId("fnd"),
        engagementId,
        now: at,
        model: result.model,
        draftedAt: result.draftedAt,
        edited: editing.edited,
      });
      const db = getDb();
      const linked = linkDraftedFinding(finding, db.collection("findings").getAll(), db.collection("evidence").getAll(), at);
      // The finding first: if the evidence write fails it is a finding
      // without evidence, not evidence pointing at nothing.
      db.collection("findings").bulkPut(linked.findings);
      db.collection("evidence").bulkPut(linked.evidence);
      onClose();
      navigate(`/lab?e=${encodeURIComponent(engagementId)}&view=findings&item=${encodeURIComponent(finding.id)}`);
      toast({ kind: "success", message: t("drafting.saved", { title: finding.title }) });
    } catch {
      setSaving(false);
      toast({ kind: "danger", message: t("drafting.saveFailed") });
    }
  };

  const footer =
    run?.phase === "ready" ? (
      <div className="draft-foot">
        <p className={`draft-foot__status${reviewed && reviewed.blocking > 0 ? " is-blocked" : ""}`} id="draft-save-status" role="status">
          {reviewed && reviewed.blocking > 0 ? (
            <>
              <AlertTriangle size={14} aria-hidden /> {t("drafting.footer.blocking", { count: reviewed.blocking })}
            </>
          ) : reviewed ? (
            t("drafting.footer.ready")
          ) : null}
        </p>
        <button type="button" className="btn btn--ghost" onClick={close}>
          {t("drafting.discard")}
        </button>
        <button type="button" className="btn btn--secondary" onClick={() => draftFrom(selected, includeSensitive)}>
          {t("drafting.again")}
        </button>
        <button
          type="button"
          className="btn btn--primary"
          disabled={!canSave || saving}
          aria-describedby="draft-save-status"
          onClick={save}
        >
          {t("drafting.save")}
        </button>
      </div>
    ) : undefined;

  return (
    <Dialog open onClose={close} title={t("drafting.title")} className="draft-dialog" footer={footer}>
      <div className="draft-meta">
        <Cpu size={14} aria-hidden />
        <span className="draft-meta__model" title={modelName}>
          {t("drafting.model", { model: modelName || "—" })}
        </span>
        <span className="draft-meta__sep" aria-hidden>
          ·
        </span>
        <span>{t("drafting.local")}</span>
        {running && (
          <>
            <span className="draft-meta__time" aria-live="off">
              {t("drafting.elapsed", { seconds })}
            </span>
            <button type="button" className="btn btn--secondary btn--sm" onClick={cancel}>
              <Square size={11} aria-hidden /> {t("drafting.cancel")}
            </button>
          </>
        )}
      </div>

      {chosen.length === 0 && !result ? (
        <PanelNote title={t("drafting.missing")} />
      ) : run?.phase === "running" ? (
        <div className="draft-running" role="status">
          <p className="draft-running__lead">{t("drafting.running", { count: run.count })}</p>
          <p className="draft-running__hint">{t("drafting.runningHint")}</p>
          {run.chars > 0 && <p className="draft-running__chars">{t("drafting.received", { count: run.chars })}</p>}
        </div>
      ) : run?.phase === "failed" ? (
        <FailedState
          code={run.code}
          t={t}
          chosen={chosen}
          selected={selected}
          onRetry={(ids, sensitive) => {
            setSelected(ids);
            setIncludeSensitive(sensitive);
            draftFrom(ids, sensitive);
          }}
          includeSensitive={includeSensitive}
          onOpenSetup={() => {
            close();
            navigate("/jarvis");
            useAssistantUi.getState().openSettings("model");
          }}
        />
      ) : result && editing && reviewed ? (
        <div className="draft-split">
          <EvidenceColumn
            pack={result.pack}
            findings={findings}
            evidence={allEvidence}
            onIncludeSensitive={() => {
              setIncludeSensitive(true);
              draftFrom(selected, true);
            }}
          />
          <DraftReview
            draft={editing.draft}
            reviewed={reviewed}
            pack={result.pack}
            removed={mergeRemoved(editing.removed, reviewed.rejected)}
            onAction={actions}
          />
        </div>
      ) : null}
    </Dialog>
  );
}

function mergeRemoved(first: RejectedIdentifier[], current: RejectedIdentifier[]): RejectedIdentifier[] {
  const seen = new Set<string>();
  return [...first, ...current].filter((item) => {
    const key = `${item.kind}|${item.value}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function PanelNote({ title, body, children }: { title: string; body?: string; children?: React.ReactNode }) {
  return (
    <div className="draft-state" role="alert">
      <h3 className="draft-state__title">
        <AlertTriangle size={16} aria-hidden /> {title}
      </h3>
      {body && <p className="draft-state__body">{body}</p>}
      {children}
    </div>
  );
}

const SETUP_CODES: DraftErrorCode[] = ["disabled", "engine_not_ready"];

function FailedState({
  code,
  t,
  chosen,
  selected,
  onRetry,
  includeSensitive,
  onOpenSetup,
}: {
  code: DraftErrorCode;
  t: DraftingTranslate;
  chosen: { id: string; title: string }[];
  selected: string[];
  onRetry: (ids: string[], includeSensitive: boolean) => void;
  includeSensitive: boolean;
  onOpenSetup: () => void;
}) {
  const [keep, setKeep] = useState<string[]>(selected);
  const title = t(`drafting.error.${code}.title` as never);
  const body = t(`drafting.error.${code}.body` as never);

  if (code === "cancelled") {
    return (
      <div className="draft-state draft-state--quiet" role="status">
        <h3 className="draft-state__title">
          <Ban size={16} aria-hidden /> {title}
        </h3>
        <p className="draft-state__body">{body}</p>
        <div className="draft-state__actions">
          <button type="button" className="btn btn--secondary btn--sm" onClick={() => onRetry(selected, includeSensitive)}>
            {t("drafting.again")}
          </button>
        </div>
      </div>
    );
  }

  if (code === "context_exceeded") {
    return (
      <PanelNote title={title} body={body}>
        <fieldset className="draft-keep">
          <legend className="sr-only">{t("drafting.evidence.heading")}</legend>
          {chosen.map((item) => (
            <label key={item.id} className="draft-keep__row">
              <input
                type="checkbox"
                checked={keep.includes(item.id)}
                aria-label={t("drafting.keep", { title: item.title })}
                onChange={(event) =>
                  setKeep((current) =>
                    event.target.checked ? [...current, item.id] : current.filter((id) => id !== item.id),
                  )
                }
              />
              <span className="truncate">{item.title}</span>
            </label>
          ))}
        </fieldset>
        <div className="draft-state__actions">
          <button
            type="button"
            className="btn btn--primary btn--sm"
            disabled={keep.length === 0}
            onClick={() => onRetry(selected.filter((id) => keep.includes(id)), includeSensitive)}
          >
            {t("drafting.retryWith", { count: keep.length })}
          </button>
        </div>
      </PanelNote>
    );
  }

  return (
    <PanelNote title={title} body={body}>
      <div className="draft-state__actions">
        {SETUP_CODES.includes(code) ? (
          <button type="button" className="btn btn--primary btn--sm" onClick={onOpenSetup}>
            {t("drafting.openSetup")}
          </button>
        ) : code === "no_evidence" ? (
          <button type="button" className="btn btn--primary btn--sm" onClick={() => onRetry(selected, true)}>
            {t("drafting.evidence.includeSensitive")}
          </button>
        ) : (
          <button type="button" className="btn btn--secondary btn--sm" onClick={() => onRetry(selected, includeSensitive)}>
            {t("drafting.again")}
          </button>
        )}
      </div>
    </PanelNote>
  );
}
