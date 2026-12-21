import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { Engagement, SummaryDraft } from "@/domain/lab";
import type { ReportModel } from "@/domain/report/model";
import { reviewSummary, summaryText } from "@/domain/report/summaryDraft";
import { LOCALE_NAMES, useT, type Locale, type MessageKey } from "@/lib/i18n";
import { useUi } from "@/state/ui";
import {
  clientReportOf,
  saveClientReport,
  startSummaryDraft,
  stopSummaryDraft,
  useSummaryRuns,
  type ClientReportFields,
} from "./clientReport";

const SAVE_DELAY_MS = 600;

/** What is stored with what was typed since on top. Typing is saved a moment
    after it stops, when a field is left, and when the view or the app closes. */
function useClientReport({ id, clientReport }: Engagement) {
  const [typed, setTyped] = useState<Partial<ClientReportFields>>({});
  const unsaved = useRef<Partial<ClientReportFields>>({});
  const [saved, setSaved] = useState(false);

  const save = useCallback(() => {
    if (Object.keys(unsaved.current).length === 0) return;
    saveClientReport(id, unsaved.current);
    unsaved.current = {};
    setTyped({});
    setSaved(true);
  }, [id]);

  const type = (part: Partial<ClientReportFields>) => {
    unsaved.current = { ...unsaved.current, ...part };
    setTyped(unsaved.current);
    setSaved(false);
  };

  useEffect(() => {
    const timer = window.setTimeout(save, SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [typed, save]);
  useEffect(() => {
    window.addEventListener("pagehide", save);
    return () => {
      window.removeEventListener("pagehide", save);
      save();
    };
  }, [save]);

  const fields = { summary: "", preparedBy: "", ...clientReport, ...typed };
  return { fields, type, save, saved };
}

/** The report's executive summary: a field the tester writes in, and a draft
    from the report's findings that joins it once its sentences are settled. */
export function ReportSummary({ engagement, model }: { engagement: Engagement; model: ReportModel }) {
  const { t, locale } = useT();
  const toast = useUi((s) => s.toast);
  const { fields, type, save, saved } = useClientReport(engagement);
  const run = useSummaryRuns((s) => s.runs[engagement.id]);
  const area = useRef<HTMLTextAreaElement>(null);
  const ids = useId();
  const empty = model.findings.length === 0;
  const running = run?.phase === "running";

  /** Take the draft off the page, into the summary or not, with a way back. */
  const settle = (draft: SummaryDraft, use: boolean) => {
    save();
    const before = clientReportOf(engagement.id);
    const summary = use ? summaryText(before.summary, draft) : before.summary;
    saveClientReport(engagement.id, { draft: undefined, ...(use && { summary, draftedWith: draft.model }) });
    area.current?.focus();
    toast({
      kind: "success",
      messageKey: use ? "lab.report.summary.used" : "lab.report.summary.discarded",
      actionKey: "action.undo",
      onAction: () => {
        // Text typed since stays: only an untouched summary goes back.
        const untouched = clientReportOf(engagement.id).summary === summary;
        saveClientReport(engagement.id, {
          draft,
          ...(untouched && { summary: before.summary, draftedWith: before.draftedWith }),
        });
      },
    });
  };

  return (
    <section className="lab-panel" aria-labelledby={`${ids}-title`}>
      <header className="lab-panel__h">
        <h2 id={`${ids}-title`} className="lab-panel__t">
          {t("lab.report.summary.title")}
        </h2>
      </header>
      <div className="lab-panel__b lab-report__summary">
        <div className="field">
          <label htmlFor={`${ids}-text`}>{t("lab.report.summary.label")}</label>
          <textarea
            ref={area}
            id={`${ids}-text`}
            className="textarea"
            rows={6}
            value={fields.summary}
            aria-describedby={`${ids}-hint`}
            onChange={(e) => type({ summary: e.target.value })}
            onBlur={save}
          />
          <p id={`${ids}-hint`} className="field-hint">
            {t("lab.report.summary.hint")}
          </p>
        </div>

        {fields.draft ? (
          <DraftedSummary
            draft={fields.draft}
            report={model}
            onChange={(draft) => type({ draft })}
            onLeave={save}
            onSettle={settle}
          />
        ) : (
          <div className="lab-report__row">
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              disabled={empty && !running}
              onClick={() =>
                running
                  ? stopSummaryDraft(engagement.id)
                  : void startSummaryDraft(engagement.id, model, LOCALE_NAMES[locale as Locale])
              }
            >
              {t(running ? "lab.report.summary.stop" : "lab.report.summary.draft")}
            </button>
            {running && <p role="status">{t("lab.report.summary.drafting", { count: run.count })}</p>}
            {empty && <p>{t("lab.report.summary.noFindings")}</p>}
            {run?.phase === "failed" && <p role="alert">{t(`lab.report.summary.error.${run.error}`)}</p>}
          </div>
        )}

        <div className="field lab-report__author">
          <label htmlFor={`${ids}-author`}>{t("lab.report.summary.preparedBy")}</label>
          <input
            id={`${ids}-author`}
            className="input"
            value={fields.preparedBy}
            aria-describedby={`${ids}-author-hint`}
            onChange={(e) => type({ preparedBy: e.target.value })}
            onBlur={save}
          />
          <p id={`${ids}-author-hint`} className="field-hint">
            {t("lab.report.summary.preparedByHint")}
          </p>
        </div>
        <p className="field-hint" aria-live="polite">
          {saved ? t("lab.report.summary.saved") : ""}
        </p>
      </div>
    </section>
  );
}

/** The model's sentences, each editable, with the findings it rests on and
    what the guard found. None is used while one still needs a look. */
function DraftedSummary({
  draft,
  report,
  onChange,
  onLeave,
  onSettle,
}: {
  draft: SummaryDraft;
  report: ReportModel;
  onChange: (draft: SummaryDraft) => void;
  onLeave: () => void;
  onSettle: (draft: SummaryDraft, use: boolean) => void;
}) {
  const { t } = useT();
  const { flags, blocking } = reviewSummary(draft, report);
  const titleOf = (label: string) => {
    const id = draft.findings.find((finding) => finding.label === label)?.id;
    return report.findings.find((finding) => finding.id === id)?.title ?? [];
  };
  const usable = blocking === 0 && summaryText("", draft) !== "";

  const update = (index: number, part: Partial<SummaryDraft["sentences"][number]>) =>
    onChange({
      ...draft,
      sentences: draft.sentences.map((sentence, i) => (i === index ? { ...sentence, ...part } : sentence)),
    });

  return (
    <fieldset className="lab-report__draft">
      <legend>{t("lab.report.summary.review", { model: draft.model })}</legend>
      <ol>
        {draft.sentences.map((sentence, index) => {
          const name = t("lab.report.summary.sentence", { number: index + 1 });
          const open = flags.filter((flag) => flag.index === index);
          const rests = sentence.cites.flatMap(titleOf);
          return (
            <li key={index}>
              <textarea
                className="textarea"
                aria-label={name}
                rows={2}
                value={sentence.text}
                disabled={sentence.removed}
                onChange={(e) => update(index, { text: e.target.value, checked: false })}
                onBlur={onLeave}
              />
              {sentence.removed ? (
                <p>{t("lab.report.summary.removed")}</p>
              ) : (
                rests.length > 0 && <p>{t("lab.report.summary.rests", { list: rests.join(", ") })}</p>
              )}
              {open.map((flag) => (
                <p key={`${flag.kind}-${flag.detail ?? ""}`} className="lab-report__flag">
                  {t(`lab.report.summary.flag.${flag.kind}` as MessageKey, { fact: flag.detail ?? "" })}
                </p>
              ))}
              <div className="lab-report__row">
                {!sentence.removed && (open.length > 0 || sentence.checked) && (
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    aria-pressed={sentence.checked}
                    aria-label={`${t("lab.report.summary.check")}: ${name}`}
                    onClick={() => update(index, { checked: !sentence.checked })}
                  >
                    {t("lab.report.summary.check")}
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  aria-label={`${t(sentence.removed ? "lab.report.summary.restore" : "lab.report.summary.remove")}: ${name}`}
                  onClick={() => update(index, { removed: !sentence.removed })}
                >
                  {t(sentence.removed ? "lab.report.summary.restore" : "lab.report.summary.remove")}
                </button>
              </div>
            </li>
          );
        })}
      </ol>
      <div className="lab-report__row">
        <button type="button" className="btn btn--secondary btn--sm" disabled={!usable} onClick={() => onSettle(draft, true)}>
          {t("lab.report.summary.use")}
        </button>
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => onSettle(draft, false)}>
          {t("lab.report.summary.discard")}
        </button>
        {blocking > 0 && <p role="status">{t("lab.report.summary.blocking", { count: blocking })}</p>}
      </div>
    </fieldset>
  );
}
