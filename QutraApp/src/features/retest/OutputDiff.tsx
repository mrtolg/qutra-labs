import { useMemo } from "react";
import { diffLines, foldUnchanged, type DiffLine } from "@/domain/retest";
import { useT } from "./i18n";

/* Old output against new, as one column of lines marked added or removed.
   A line that changes on every run is dimmed and says so; it is never
   hidden. Long unchanged stretches fold to a count. */

const SIGN = { same: " ", added: "+", removed: "−" } as const;

function Line({ line }: { line: DiffLine }) {
  const { t } = useT();
  return (
    <div className={`rt-line rt-line--${line.op}${line.volatile && line.op !== "same" ? " is-volatile" : ""}`}>
      <span className="rt-line__sign" aria-hidden>
        {SIGN[line.op]}
      </span>
      {line.op !== "same" && (
        <span className="sr-only">{t(line.op === "added" ? "retest.diff.addedLine" : "retest.diff.removedLine")} </span>
      )}
      <span className="rt-line__text">{line.text || " "}</span>
      {line.volatile && line.op !== "same" && <span className="rt-line__tag">{t("retest.diff.volatile")}</span>}
    </div>
  );
}

export function OutputDiff({
  label,
  before,
  after,
  volatile,
}: {
  label: string;
  before: string;
  after: string;
  volatile: readonly RegExp[];
}) {
  const { t } = useT();
  const diff = useMemo(() => diffLines(before, after, { volatile }), [before, after, volatile]);

  if (diff.kind === "too_large") {
    return (
      <section className="rt-diff" aria-label={t("retest.diff.region", { check: label })}>
        <p className="rt-diff__summary">{t("retest.diff.tooLarge")}</p>
        <div className="rt-diff__both">
          <figure>
            <figcaption>{t("retest.diff.before")}</figcaption>
            <pre className="rt-diff__pre">{diff.before.join("\n")}</pre>
          </figure>
          <figure>
            <figcaption>{t("retest.diff.after")}</figcaption>
            <pre className="rt-diff__pre">{diff.after.join("\n")}</pre>
          </figure>
        </div>
      </section>
    );
  }

  const changed = diff.added + diff.removed > 0;
  return (
    <section className="rt-diff" aria-label={t("retest.diff.region", { check: label })} data-testid="retest-diff">
      <p className="rt-diff__summary">
        {changed ? t("retest.diff.summary", { added: diff.added, removed: diff.removed }) : t("retest.diff.same")}
      </p>
      {changed && (
        <div className="rt-diff__lines">
          {foldUnchanged(diff.lines).map((line, index) =>
            line.op === "skip" ? (
              <div key={index} className="rt-line rt-line--skip">
                {t("retest.diff.skip", { count: line.count })}
              </div>
            ) : (
              <Line key={index} line={line} />
            ),
          )}
        </div>
      )}
    </section>
  );
}
