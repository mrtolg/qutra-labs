import { lazy, Suspense } from "react";
import { resolveLocale } from "@/lib/i18n/locales";
import { getDb } from "@/lib/db/database";
import { useDraftLaunch } from "./launch";

/* Loads the review panel, with its words in the reader's language, the
   first time a draft is asked for. */
const DraftPanel = lazy(() => {
  const locale = resolveLocale(getDb().prefs.get().locale);
  return Promise.all([
    import("./DraftPanel"),
    import("./i18n").then((m) => m.ensureDraftingLocale(locale)).catch(() => undefined),
  ]).then(([module]) => ({ default: module.DraftPanel }));
});

export default function DraftingHost() {
  const request = useDraftLaunch((state) => state.request);
  const closeDraft = useDraftLaunch((state) => state.closeDraft);
  if (!request) return null;
  return (
    <Suspense fallback={null}>
      {/* A new request starts a new panel. */}
      <DraftPanel key={`${request.engagementId}:${request.evidenceIds.join(",")}`} request={request} onClose={closeDraft} />
    </Suspense>
  );
}
