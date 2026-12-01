import { Scissors } from "lucide-react";
import type { Evidence, Finding } from "@/domain/findings";
import type { EvidencePack } from "@/domain/drafting";
import { useT } from "./i18n";

/* The evidence exactly as it was sent: label, title, the text the model
   received, and a mark where the middle of a long record was left out. */

export const entryId = (label: string) => `draft-ev-${label}`;

const HIGHLIGHT_MS = 1600;
const highlightTimers = new Map<string, number>();

/** Bring one entry into view, mark it for a moment and move focus to it,
    so a keyboard user lands where the chip pointed. */
export function revealEntry(label: string) {
  const node = document.getElementById(entryId(label));
  if (!node) return;
  const reduce =
    document.documentElement.dataset.reduceMotion === "true" ||
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  node.scrollIntoView?.({ block: "start", behavior: reduce ? "auto" : "smooth" });
  node.focus({ preventScroll: true });
  node.classList.add("is-shown");
  window.clearTimeout(highlightTimers.get(label));
  highlightTimers.set(
    label,
    window.setTimeout(() => node.classList.remove("is-shown"), HIGHLIGHT_MS),
  );
}

export function EvidenceColumn({
  pack,
  findings,
  evidence,
  onIncludeSensitive,
}: {
  pack: EvidencePack;
  findings: Finding[];
  evidence: Evidence[];
  onIncludeSensitive: () => void;
}) {
  const { t } = useT();
  return (
    <section className="draft-ev" aria-labelledby="draft-ev-heading">
      <h3 id="draft-ev-heading" className="draft-col__heading">
        {t("drafting.evidence.heading")}
      </h3>
      {pack.omitted > 0 && (
        <p className="draft-ev__omitted">
          {t("drafting.evidence.omitted", { count: pack.omitted })}{" "}
          <button type="button" className="btn btn--ghost btn--sm" onClick={onIncludeSensitive}>
            {t("drafting.evidence.includeSensitive")}
          </button>
        </p>
      )}
      <ol className="draft-ev__list">
        {pack.entries.map((entry) => {
          const record = evidence.find((item) => item.id === entry.evidenceId);
          const owner = record?.findingId ? findings.find((f) => f.id === record.findingId) : undefined;
          return (
            <li key={entry.label}>
              <article
                id={entryId(entry.label)}
                className="draft-entry"
                tabIndex={-1}
                aria-labelledby={`${entryId(entry.label)}-t`}
              >
                <header className="draft-entry__head">
                  <span className="draft-label">{entry.label}</span>
                  <h4 id={`${entryId(entry.label)}-t`} className="draft-entry__title" title={entry.title}>
                    {entry.title}
                  </h4>
                  {entry.truncated && (
                    <span className="draft-entry__cut">
                      <Scissors size={11} aria-hidden /> {t("drafting.evidence.truncated")}
                    </span>
                  )}
                </header>
                {entry.truncated && <p className="draft-entry__note">{t("drafting.evidence.truncatedHint")}</p>}
                {owner && (
                  <p className="draft-entry__note">{t("drafting.evidence.linkedElsewhere", { title: owner.title })}</p>
                )}
                {entry.text ? (
                  <pre className="draft-entry__text">{entry.text}</pre>
                ) : (
                  <p className="draft-entry__note">{t("drafting.evidence.empty")}</p>
                )}
              </article>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
