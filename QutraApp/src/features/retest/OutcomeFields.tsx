import type { FindingStatus, RetestOutcome } from "@/domain/findings";
import { RetestOutcome as Outcomes } from "@/domain/findings";
import { findingStatusLabel } from "@/features/lab/labels";
import { useT, type RetestKey } from "./i18n";

/* The outcome and the note, for a retest and for its correction. Each
   outcome shows the status the finding would move to. */
export function OutcomeFields({
  legend,
  name,
  outcome,
  note,
  status,
  statusFor,
  onOutcome,
  onNote,
}: {
  legend: string;
  /** Tells this group's radio buttons from another's on the panel. */
  name: string;
  outcome: RetestOutcome | undefined;
  note: string;
  /** The finding's status now. */
  status: FindingStatus;
  statusFor: (outcome: RetestOutcome) => FindingStatus;
  onOutcome: (outcome: RetestOutcome) => void;
  onNote: (note: string) => void;
}) {
  const { t } = useT();
  const effect = (option: RetestOutcome) => {
    const next = statusFor(option);
    const label = findingStatusLabel(t, next);
    return next === status ? t("retest.outcome.stays", { status: label }) : `${findingStatusLabel(t, status)} → ${label}`;
  };
  return (
    <>
      <fieldset className="rt-outcome">
        <legend>{legend}</legend>
        {Outcomes.options.map((option) => (
          <label key={option} className={`rt-outcome__option${outcome === option ? " is-chosen" : ""}`}>
            <input type="radio" name={name} value={option} checked={outcome === option} onChange={() => onOutcome(option)} />
            <span className="rt-outcome__name">{t(`retest.outcome.${option}` as RetestKey)}</span>
            <span className="rt-outcome__effect">{effect(option)}</span>
          </label>
        ))}
      </fieldset>
      <label className="field">
        <span>{t("retest.note.label")}</span>
        <textarea className="input rt-textarea" value={note} placeholder={t("retest.note.placeholder")} onChange={(event) => onNote(event.target.value)} />
      </label>
    </>
  );
}
