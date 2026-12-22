import { AlertTriangle, CheckCircle2, CircleSlash, FileText, Globe } from "lucide-react";
import type { AuthorizationScope } from "@/domain/lab";
import type { InvestigationFile } from "@/lib/investigationFiles";
import { evaluateTarget, type ScopeDecisionReason } from "@/domain/lab/scope";
import type { PlannedCheck, Replay } from "@/domain/retest";
import { builtinErrorKey, CORS_ORIGIN } from "@/lib/builtinTools";
import { scopeDecisionLabel } from "@/features/lab/toolLabels";
import { fileRunErrorKey } from "@/features/lab/fileRunErrors";
import { useT, type AnyKey, type RetestKey, type RetestTranslate } from "./i18n";
import { EvidenceNumber } from "./EvidenceNumber";
import { OutputDiff } from "./OutputDiff";
import type { CheckResult } from "./runCheck";

/* One check of a retest: what will be sent again and to where, what the
   scope says about it today, and once it ran, its state and the output
   before against after. */

export type CheckPhase = { phase: "waiting" } | { phase: "running" } | { phase: "done"; result: CheckResult };

const SCOPE_REASONS: readonly string[] = [
  "allowed_local",
  "allowed_in_scope",
  "excluded",
  "out_of_scope",
  "scope_expired",
  "outside_window",
  "no_acknowledgment",
  "no_scope",
];

/** A refusal or failure code in the words its own tool uses for it. */
function reasonText(t: RetestTranslate, kind: Replay["kind"], code: string): string {
  if (kind === "file") return t(fileRunErrorKey(code));
  if (SCOPE_REASONS.includes(code)) return scopeDecisionLabel(t, code as ScopeDecisionReason);
  return t(builtinErrorKey(code) as AnyKey);
}

export function checkLabel(t: RetestTranslate, planned: PlannedCheck, files: readonly InvestigationFile[]): string {
  const { replay } = planned;
  if (replay.kind === "check") return `${replay.tool.toUpperCase()} · ${replay.target}`;
  const file = files.find((f) => f.id === replay.fileId);
  return t("retest.check.file", { tool: replay.descriptorId, file: file?.name ?? replay.fileId });
}

/** What leaves this computer when the check runs, in its own tool's words. */
function sentBy(t: RetestTranslate, replay: Extract<Replay, { kind: "check" }>): string {
  switch (replay.tool) {
    case "http":
      return t("builtin.http.dest", { origin: CORS_ORIGIN });
    case "tls":
      return `${replay.target} ${t("builtin.tls.dest")}`;
    case "rdap":
      return `${replay.target} ${t("builtin.rdap.dest")}`;
  }
}

export function CheckCard({
  planned,
  label,
  number,
  phase,
  scope,
  volatile,
}: {
  planned: PlannedCheck;
  label: string;
  /** The number of the evidence compared with. */
  number: number | undefined;
  phase: CheckPhase;
  scope: AuthorizationScope | undefined;
  volatile: readonly RegExp[];
}) {
  const { t, locale } = useT();
  const { replay, latest } = planned;
  const decision = replay.kind === "check" ? evaluateTarget(replay.target, scope) : null;
  const revisionNow = scope?.revision ?? 0;
  const revisionChanged = replay.kind === "check" && replay.scopeRevision !== undefined && replay.scopeRevision !== revisionNow;
  const result = phase.phase === "done" ? phase.result : null;

  return (
    <li className="rt-check" data-testid="retest-check">
      <div className="rt-check__head">
        {replay.kind === "check" ? <Globe size={14} aria-hidden /> : <FileText size={14} aria-hidden />}
        <span className="rt-check__label">{label}</span>
        <CheckState phase={phase} t={t} />
      </div>
      <p className="rt-check__from">
        {t("retest.diff.before")}: <EvidenceNumber value={number} /> {latest.title} · {new Date(latest.capturedAt).toLocaleString(locale)}
      </p>
      {!result && replay.kind === "file" && <p className="rt-check__note">{t("retest.check.fileNote")}</p>}
      {!result && replay.kind === "check" && decision?.allowed && (
        <p className="rt-check__note">
          {scopeDecisionLabel(t, decision.reason)}. {sentBy(t, replay)}
        </p>
      )}
      {revisionChanged && (
        <p className="rt-check__note is-warning">
          <AlertTriangle size={13} aria-hidden />{" "}
          {t("retest.scope.changed", { before: replay.scopeRevision ?? 0, now: revisionNow })}
        </p>
      )}
      {decision && !decision.allowed && !result && (
        <p className="rt-check__note is-warning">
          <AlertTriangle size={13} aria-hidden /> {t("retest.scope.blocked", { reason: scopeDecisionLabel(t, decision.reason) })}
        </p>
      )}
      {result && result.check.state !== "ok" && (
        <p className="rt-check__note is-warning" role="alert">
          <AlertTriangle size={13} aria-hidden /> {reasonText(t, replay.kind, result.check.errorCode ?? "unknown")}
        </p>
      )}
      {result?.output !== undefined && <OutputDiff label={label} before={result.before} after={result.output} volatile={volatile} />}
    </li>
  );
}

function CheckState({ phase, t }: { phase: CheckPhase; t: RetestTranslate }) {
  if (phase.phase === "running") {
    return (
      <span className="rt-state">
        <span className="spin" aria-hidden />
      </span>
    );
  }
  if (phase.phase === "waiting") return <span className="rt-state rt-muted">{t("retest.check.waiting")}</span>;
  const state = phase.result.check.state;
  return (
    <span className={`rt-state is-${state}`}>
      {state === "ok" ? <CheckCircle2 size={13} aria-hidden /> : state === "refused" ? <CircleSlash size={13} aria-hidden /> : <AlertTriangle size={13} aria-hidden />}{" "}
      {t(`retest.check.${state}` as RetestKey)}
    </span>
  );
}
