import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Info } from "lucide-react";
import { Severity } from "@/domain/findings";
import {
  flagKey,
  isBlocking,
  type Cited,
  type DraftField,
  type EvidencePack,
  type Flag,
  type ModelDraft,
  type RejectedIdentifier,
  type Reviewed,
} from "@/domain/drafting";
import type { MessageKey } from "@/lib/i18n";
import { useT, type DraftingKey, type DraftingTranslate } from "./i18n";
import { revealEntry } from "./EvidenceColumn";
import { flagsAt, foundElsewhere, keysOf, sentenceAt, type ListField, type SentenceField } from "./review";

/* The draft as the tester reviews it: every sentence with the evidence it
   cites and, when the guard flagged it, the reason in words. A flagged
   sentence is edited, removed or marked "checked by me". */

export interface DraftActions {
  editText(field: SentenceField, index: number | undefined, text: string): void;
  remove(field: ListField, index: number): void;
  setTitle(title: string): void;
  setSeverity(severity: ModelDraft["severity"]): void;
  check(keys: string[], on: boolean): void;
}

interface Shared {
  t: DraftingTranslate;
  pack: EvidencePack;
  reviewed: Reviewed;
  onAction: DraftActions;
}

/** A message with `{fact}` shown as code. */
function withFact(message: string, fact: string | undefined) {
  const parts = message.split("{fact}");
  return parts.map((part, i) => (
    <span key={i}>
      {part}
      {i < parts.length - 1 && <code className="draft-fact">{fact}</code>}
    </span>
  ));
}

function FlagLine({ flag, sentence, t, pack }: { flag: Flag; sentence?: Cited; t: DraftingTranslate; pack: EvidencePack }) {
  const blocking = isBlocking(flag.kind);
  const cited = (sentence?.cites ?? []).filter((label) => pack.entries.some((entry) => entry.label === label));
  let key = `drafting.flag.${flag.kind}` as DraftingKey;
  if (flag.kind === "not_in_evidence" && cited.length === 0) key = "drafting.flag.not_in_evidence.title";
  const elsewhere =
    flag.kind === "not_in_evidence" && sentence && flag.detail && cited.length > 0
      ? foundElsewhere(pack, flag.detail, sentence.text, cited)
      : [];
  const Icon = blocking ? AlertTriangle : Info;
  return (
    <li className={`draft-flag${blocking ? " is-blocking" : ""}`}>
      <Icon size={13} aria-hidden className="draft-flag__icon" />
      <span>
        <span className="draft-flag__kind">{blocking ? t("drafting.flag.blocking") : t("drafting.flag.note")}</span>{" "}
        {withFact(t(key, { cited: cited.join(", ") }), flag.detail)}
        {elsewhere.length > 0 && (
          <> {t("drafting.flag.foundElsewhere", { found: elsewhere.join(", "), cited: cited.join(", ") })}</>
        )}
      </span>
    </li>
  );
}

function Chips({ cites, t, pack }: { cites: string[]; t: DraftingTranslate; pack: EvidencePack }) {
  if (cites.length === 0) return null;
  return (
    <span className="draft-chips">
      {cites.map((label) =>
        pack.entries.some((entry) => entry.label === label) ? (
          <button
            key={label}
            type="button"
            className="draft-chip"
            aria-label={t("drafting.chip", { label })}
            onClick={() => revealEntry(label)}
          >
            {label}
          </button>
        ) : (
          <span key={label} className="draft-chip is-unknown">
            {label}
          </span>
        ),
      )}
    </span>
  );
}

/** The flags on one sentence or the title, and the "checked by me" switch. */
function useFlags(reviewed: Reviewed, field: DraftField, index?: number) {
  const open = flagsAt(reviewed.flags, field, index);
  const checked = flagsAt(reviewed.checked, field, index);
  const blocking = open.filter((flag) => isBlocking(flag.kind));
  return { open, checked, blocking };
}

function CheckButton({
  blocking,
  checked,
  onAction,
  t,
  label,
}: {
  blocking: Flag[];
  checked: Flag[];
  onAction: DraftActions;
  t: DraftingTranslate;
  label: string;
}) {
  if (blocking.length > 0) {
    return (
      <button
        type="button"
        className="btn btn--ghost btn--sm"
        aria-label={`${t("drafting.sentence.check")}: ${label}`}
        onClick={() => onAction.check(keysOf(blocking), true)}
      >
        <CheckCircle2 size={13} aria-hidden /> {t("drafting.sentence.check")}
      </button>
    );
  }
  if (checked.length > 0) {
    return (
      <button
        type="button"
        className="btn btn--ghost btn--sm"
        aria-label={`${t("drafting.sentence.uncheck")}: ${label}`}
        onClick={() => onAction.check(checked.map(flagKey), false)}
      >
        {t("drafting.sentence.uncheck")}
      </button>
    );
  }
  return null;
}

function Sentence({
  field,
  index,
  sentence,
  t,
  pack,
  reviewed,
  onAction,
}: Shared & { field: SentenceField; index?: number; sentence: Cited }) {
  const [editing, setEditing] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const { open, checked, blocking } = useFlags(reviewed, field, index);
  const short = sentence.text.length > 48 ? `${sentence.text.slice(0, 48)}…` : sentence.text;

  useEffect(() => {
    if (editing) area.current?.focus();
  }, [editing]);

  const finish = () => {
    setEditing(false);
    requestAnimationFrame(() => editButton.current?.focus());
  };

  const state = blocking.length > 0 ? " is-flagged" : checked.length > 0 ? " is-checked" : "";
  return (
    <li className={`draft-s${state}`} data-testid="draft-sentence">
      {editing ? (
        <textarea
          ref={area}
          className="input draft-s__edit"
          aria-label={t("drafting.sentence.editLabel")}
          value={sentence.text}
          rows={Math.min(6, Math.max(2, Math.ceil(sentence.text.length / 70)))}
          onChange={(event) => onAction.editText(field, index, event.target.value)}
          onKeyDown={(event) => {
            // Escape ends the edit, not the whole review.
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              finish();
            }
          }}
        />
      ) : (
        <p className="draft-s__text">{sentence.text}</p>
      )}
      <div className="draft-s__row">
        <Chips cites={sentence.cites} t={t} pack={pack} />
        <span className="draft-s__actions" role="group" aria-label={t("drafting.sentence.actions")}>
          <button
            ref={editButton}
            type="button"
            className="btn btn--ghost btn--sm"
            aria-label={`${editing ? t("drafting.sentence.done") : t("drafting.sentence.edit")}: ${short}`}
            aria-expanded={editing}
            onClick={() => (editing ? finish() : setEditing(true))}
          >
            {editing ? t("drafting.sentence.done") : t("drafting.sentence.edit")}
          </button>
          {field !== "severityReason" && index !== undefined && (
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              aria-label={`${t("drafting.sentence.remove")}: ${short}`}
              onClick={() => onAction.remove(field, index)}
            >
              {t("drafting.sentence.remove")}
            </button>
          )}
          <CheckButton blocking={blocking} checked={checked} onAction={onAction} t={t} label={short} />
        </span>
      </div>
      {open.length > 0 && (
        <ul className="draft-flags">
          {open.map((flag) => (
            <FlagLine key={flagKey(flag)} flag={flag} sentence={sentence} t={t} pack={pack} />
          ))}
        </ul>
      )}
      {blocking.length === 0 && checked.length > 0 && (
        <p className="draft-s__checked">
          <CheckCircle2 size={13} aria-hidden /> {t("drafting.sentence.checked")}
        </p>
      )}
    </li>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="draft-group">
      <h4 className="draft-group__title">{title}</h4>
      {children}
    </section>
  );
}

function SentenceList({ field, draft, ...shared }: Shared & { field: ListField; draft: ModelDraft }) {
  const { t } = shared;
  const list = draft[field];
  return (
    <Group title={t(`drafting.field.${field}`)}>
      {list.length === 0 ? (
        <p className="draft-none">{t("drafting.field.none")}</p>
      ) : (
        <ol className="draft-sentences">
          {list.map((_, index) => (
            <Sentence key={index} field={field} index={index} sentence={sentenceAt(draft, field, index)} {...shared} />
          ))}
        </ol>
      )}
    </Group>
  );
}

const REMOVED_KEY: Record<RejectedIdentifier["kind"], DraftingKey> = {
  cve: "drafting.rejected.cve",
  cwe: "drafting.rejected.cwe",
  affected: "drafting.rejected.affected",
};

export function DraftReview({
  draft,
  reviewed,
  pack,
  removed,
  onAction,
}: {
  draft: ModelDraft;
  reviewed: Reviewed;
  pack: EvidencePack;
  removed: RejectedIdentifier[];
  onAction: DraftActions;
}) {
  const { t } = useT();
  const shared: Shared = { t, pack, reviewed, onAction };
  const title = useFlags(reviewed, "title");

  return (
    <section className="draft-review" aria-labelledby="draft-review-heading">
      <h3 id="draft-review-heading" className="sr-only">
        {t("drafting.title")}
      </h3>
      <div className={`draft-headline${title.blocking.length > 0 ? " is-flagged" : ""}`}>
        <label className="field draft-headline__title">
          <span>{t("drafting.field.title")}</span>
          <input className="input" value={draft.title} maxLength={120} onChange={(e) => onAction.setTitle(e.target.value)} />
        </label>
        <label className="field draft-headline__sev">
          <span>{t("drafting.field.severity")}</span>
          <select
            className="select"
            value={draft.severity}
            onChange={(e) => onAction.setSeverity(e.target.value as ModelDraft["severity"])}
          >
            {Severity.options.map((s) => (
              <option key={s} value={s}>
                {t(`lab.severity.${s}` as MessageKey)}
              </option>
            ))}
          </select>
        </label>
        {title.open.length > 0 && (
          <ul className="draft-flags draft-headline__flags">
            {title.open.map((flag) => (
              <FlagLine key={flagKey(flag)} flag={flag} t={t} pack={pack} />
            ))}
          </ul>
        )}
        {(title.blocking.length > 0 || title.checked.length > 0) && (
          <div className="draft-headline__check">
            <CheckButton blocking={title.blocking} checked={title.checked} onAction={onAction} t={t} label={t("drafting.field.title")} />
          </div>
        )}
      </div>

      <Group title={t("drafting.field.severityReason")}>
        <ol className="draft-sentences">
          <Sentence field="severityReason" sentence={draft.severityReason} {...shared} />
        </ol>
      </Group>
      <SentenceList field="description" draft={draft} {...shared} />
      <SentenceList field="impact" draft={draft} {...shared} />
      <SentenceList field="remediation" draft={draft} {...shared} />

      <Group title={t("drafting.field.affected")}>
        {draft.affected.length === 0 ? (
          <p className="draft-none">{t("drafting.field.none")}</p>
        ) : (
          <ul className="draft-values">
            {draft.affected.map((item) => (
              <li key={item} className="mono">
                {item}
              </li>
            ))}
          </ul>
        )}
      </Group>
      <Group title={t("drafting.field.cwe")}>
        {draft.cwe.length === 0 ? (
          <p className="draft-none">{t("drafting.field.none")}</p>
        ) : (
          <ul className="draft-values draft-values--inline">
            {draft.cwe.map((id) => (
              <li key={id} className="mono">
                {id}
              </li>
            ))}
          </ul>
        )}
      </Group>

      {removed.length > 0 && (
        <Group title={t("drafting.rejected.heading")}>
          <ul className="draft-removed">
            {removed.map((item) => (
              <li key={`${item.kind}|${item.value}`}>
                <s className="mono">{item.value}</s>
                <span>{withFact(t(REMOVED_KEY[item.kind]), item.value)}</span>
              </li>
            ))}
          </ul>
        </Group>
      )}
    </section>
  );
}
