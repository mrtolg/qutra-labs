import { useEffect, useRef, useState } from "react";
import type { Finding, Retest } from "@/domain/findings";
import { statusAfterCorrection } from "@/domain/retest";
import { now } from "@/lib/time";
import { useUi } from "@/state/ui";
import { useT, type RetestKey } from "./i18n";
import { OutcomeFields } from "./OutcomeFields";
import { correctRetest } from "./save";
import { useRetestDraft } from "./useRetestDraft";

/* The finding's last recorded retest, and its correction: a wrong outcome
   or note is changed on the record, which keeps what it said before. */
export function LastRetest({ retest, finding }: { retest: Retest; finding: Finding }) {
  const { t, locale } = useT();
  const toast = useUi((s) => s.toast);
  const { saved, update, clear } = useRetestDraft(retest.id);
  const [failed, setFailed] = useState(false);
  const outcome = saved?.outcome ?? retest.outcome;
  const note = saved?.note ?? retest.note;
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  /** Set by the action that opens or closes the correction, whose own
      button goes away: focus moves to what took its place. */
  const moveFocus = useRef(false);
  const correcting = Boolean(saved);
  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    if (correcting) box.current?.querySelector<HTMLInputElement>("input:checked")?.focus();
    else button.current?.focus();
  }, [correcting]);
  const start = () => {
    moveFocus.current = true;
    update({ outcome: retest.outcome, note: retest.note });
  };
  const close = () => {
    moveFocus.current = true;
    clear();
  };

  const save = () => {
    try {
      correctRetest(retest.id, outcome, note, now());
      close();
      toast({ kind: "success", message: t("retest.corrected", { outcome: t(`retest.outcome.${outcome}` as RetestKey) }) });
    } catch {
      setFailed(true);
    }
  };

  return (
    <>
      <p className="rt-finding__meta">
        <span>
          {t("retest.last", {
            date: new Date(retest.at).toLocaleDateString(locale),
            outcome: t(`retest.outcome.${retest.outcome}` as RetestKey),
          })}
        </span>
        {!saved && (
          <button ref={button} type="button" className="btn btn--ghost btn--sm" onClick={start}>
            {t("retest.correct")}
          </button>
        )}
      </p>
      {saved && (
        <div className="rt-correction" ref={box}>
          <OutcomeFields
            legend={t("retest.correct.legend")}
            name="retest-correction"
            outcome={outcome}
            note={note}
            status={finding.status}
            statusFor={(option) => statusAfterCorrection(finding, retest.at, option)}
            onOutcome={(next) => update({ outcome: next })}
            onNote={(next) => update({ note: next })}
          />
          <div className="rt-note-foot">
            {failed && (
              <span className="rt-note-error" role="alert">
                {t("retest.recordFailed")}
              </span>
            )}
            <button type="button" className="btn btn--ghost btn--sm" onClick={close}>
              {t("action.cancel")}
            </button>
            <button type="button" className="btn btn--secondary btn--sm" disabled={outcome === retest.outcome && note.trim() === retest.note} onClick={save}>
              {t("retest.correct.save")}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
