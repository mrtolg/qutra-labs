import type { CheckTool } from "@/domain/findings";
import type { VolatileLabels } from "@/domain/retest";
import { builtinTools, newRequestId, type HttpReport, type RdapReport, type TlsReport } from "@/lib/builtinTools";
import { externalTools } from "@/lib/externalTools";
import { now } from "@/lib/time";
import { httpText, rdapText, RDAP_EVENTS, tlsText, wordOr, type Translate } from "@/features/tools/builtin/summaries";
import type { CheckRunDeps } from "./runCheck";

/* The app's own tools behind a retest's checks, with each report written
   as the same text the tool's Save keeps, so old and new compare line by
   line. */
export function checkDeps(t: Translate): CheckRunDeps {
  return {
    builtin: { http: builtinTools.http, tls: builtinTools.tls, rdap: builtinTools.rdap },
    external: { run: externalTools.run, output: (runId) => externalTools.output(runId) },
    text: (tool: CheckTool, report: unknown) =>
      tool === "http"
        ? httpText(t, report as HttpReport)
        : tool === "tls"
          ? tlsText(t, report as TlsReport)
          : rdapText(t, report as RdapReport),
    newRequestId,
    now,
  };
}

/** The labels of the lines that change on every run, as the text writes them. */
export function volatileLabels(t: Translate): VolatileLabels {
  return {
    daysLeft: t("builtin.tls.daysLeft"),
    rdapDatabaseUpdated: wordOr(t, "builtin.rdap.event", "last_update_of_rdap_database", RDAP_EVENTS),
  };
}
