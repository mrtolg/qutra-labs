import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Check, PenLine, Square, X } from "lucide-react";
import type { Evidence, RetestOutcome } from "@/domain/findings";
import { DraftingError, flagKey, isBlocking, reviewCited, type Cited, type Flag } from "@/domain/drafting";
import { draftRetestNote, notePack, noteText, type NoteDraft as Drafted } from "@/domain/retest";
import { completeOnce, CompleteOnceError } from "@/lib/ai/completeOnce";
import { LOCALE_NAMES } from "@/lib/i18n";
import { useT, type RetestKey, type RetestTranslate } from "./i18n";

/* "Draft the note with Qutra": the local model writes two to four cited
   sentences from the evidence before and after, the drafting guard flags
   what the cited evidence does not show, and the tester removes or checks
   each flagged sentence before the text becomes the note. */

type Phase =
  | { phase: "idle" }
  | { phase: "running" }
  | { phase: "failed"; message: RetestKey }
  | { phase: "ready"; draft: Drafted; sentences: Cited[]; checked: Set<string> };

function failureMessage(caught: unknown): RetestKey {
  const code = caught instanceof CompleteOnceError || caught instanceof DraftingError ? caught.code : "failed";
  if (code === "disabled" || code === "engine_not_ready") return "retest.note.error.setup";
  if (code === "busy") return "retest.note.error.busy";
  return "retest.note.error.failed";
}

function flagText(t: RetestTranslate, flag: Flag): string {
  const kind = flag.kind === "advice" ? "no_citation" : flag.kind;
  const key = `retest.flag.${kind}` as RetestKey;
  return t(key, { fact: flag.detail ?? "" });
}

export function NoteDraft({
  before,
  after,
  outcome,
  targets,
  numbers,
  onUse,
}: {
  before: Evidence[];
  after: Evidence[];
  outcome: RetestOutcome | undefined;
  targets: readonly string[];
  /** Each evidence item's number in the investigation. */
  numbers: ReadonlyMap<string, number>;
  onUse: (text: string) => void;
}) {
  const { t, locale } = useT();
  const [state, setState] = useState<Phase>({ phase: "idle" });
  const live = useRef<AbortController | null>(null);
  const sent = notePack(before, after, numbers).entries;
  const count = sent.length;
  /** The old evidence alone says nothing about the fix. */
  const blocked: RetestKey | null =
    after.length === 0
      ? "retest.note.needsEvidence"
      : after.some((item) => sent.some((entry) => entry.evidenceId === item.id))
        ? null
        : "retest.note.sensitive";

  useEffect(() => () => live.current?.abort(), []);

  const start = () => {
    live.current?.abort();
    const controller = new AbortController();
    live.current = controller;
    setState({ phase: "running" });
    draftRetestNote(
      before,
      after,
      { complete: completeOnce, language: LOCALE_NAMES[locale], targets, outcome, numbers },
      controller.signal,
    ).then(
      (draft) => {
        if (live.current !== controller) return;
        live.current = null;
        setState({ phase: "ready", draft, sentences: draft.sentences, checked: new Set() });
      },
      (caught: unknown) => {
        if (live.current !== controller) return;
        live.current = null;
        setState(caught instanceof CompleteOnceError && caught.code === "cancelled" ? { phase: "idle" } : { phase: "failed", message: failureMessage(caught) });
      },
    );
  };

  const cancel = () => {
    live.current?.abort();
    live.current = null;
    setState({ phase: "idle" });
  };

  const ready = state.phase === "ready" ? state : null;
  const review = useMemo(
    () => (ready ? reviewCited(ready.sentences, "note", ready.draft.pack, { ...ready.draft.reviewContext, checked: ready.checked }) : null),
    [ready],
  );

  if (state.phase === "running") {
    return (
      <div className="rt-note-draft" role="status">
        <span className="spin" aria-hidden />
        <span>{t("retest.note.running", { count })}</span>
        <button type="button" className="btn btn--secondary btn--sm" onClick={cancel}>
          <Square size={11} aria-hidden /> {t("retest.note.cancel")}
        </button>
      </div>
    );
  }

  if (ready && review) {
    const labels = new Map(ready.draft.pack.entries.map((entry) => [entry.label, entry.title]));
    const update = (sentences: Cited[], checked: Set<string>) => setState({ ...ready, sentences, checked });
    const remove = (index: number) =>
      // A flag's key holds its sentence's index: marks start over after a removal.
      update(ready.sentences.filter((_, i) => i !== index), new Set());
    const check = (flags: Flag[]) => update(ready.sentences, new Set([...ready.checked, ...flags.map(flagKey)]));
    return (
      <div className="rt-note-draft rt-note-draft--ready" data-testid="retest-note-draft">
        <ol className="rt-note-sentences">
          {ready.sentences.map((sentence, index) => {
            const flags = review.flags.filter((flag) => flag.index === index);
            return (
              <li key={`${index}:${sentence.text}`} className={flags.some((f) => isBlocking(f.kind)) ? "is-flagged" : undefined}>
                <p className="rt-note-sentence">
                  {sentence.text}{" "}
                  {sentence.cites.map((label) => (
                    <span key={label} className="rt-cite" title={labels.get(label) ?? label}>
                      {label}
                    </span>
                  ))}
                </p>
                {flags.length > 0 && (
                  <ul className="rt-note-flags">
                    {flags.map((flag) => (
                      <li key={flagKey(flag)}>
                        <AlertTriangle size={13} aria-hidden /> {flagText(t, flag)}
                      </li>
                    ))}
                  </ul>
                )}
                <div className="rt-note-actions">
                  <button type="button" className="btn btn--ghost btn--sm" onClick={() => remove(index)}>
                    <X size={12} aria-hidden /> {t("retest.note.remove")}
                  </button>
                  {flags.length > 0 && (
                    <button type="button" className="btn btn--ghost btn--sm" onClick={() => check(flags)}>
                      <Check size={12} aria-hidden /> {t("retest.note.checked")}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
        <div className="rt-note-foot">
          {review.blocking > 0 && <span className="rt-note-blocking">{t("retest.note.blocking", { count: review.blocking })}</span>}
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => setState({ phase: "idle" })}>
            {t("retest.note.discard")}
          </button>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            disabled={review.blocking > 0 || ready.sentences.length === 0}
            onClick={() => {
              onUse(noteText(ready.sentences));
              setState({ phase: "idle" });
            }}
          >
            {t("retest.note.use")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="rt-note-draft">
      <button type="button" className="btn btn--ghost btn--sm" disabled={blocked !== null} onClick={start}>
        <PenLine size={13} aria-hidden /> {t("retest.note.draft")}
      </button>
      <span className="rt-muted">{t(blocked ?? "retest.note.local")}</span>
      {state.phase === "failed" && (
        <span className="rt-note-error" role="alert">
          {t(state.message)}
        </span>
      )}
    </div>
  );
}
