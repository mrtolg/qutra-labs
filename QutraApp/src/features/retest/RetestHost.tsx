import { lazy, Suspense } from "react";
import { resolveLocale } from "@/lib/i18n/locales";
import { getDb } from "@/lib/db/database";
import { useRetestLaunch } from "./launch";

/* Loads the retest panel, with its words in the reader's language, the
   first time a retest is asked for. */
const RetestPanel = lazy(() => {
  const locale = resolveLocale(getDb().prefs.get().locale);
  return Promise.all([
    import("./RetestPanel"),
    import("./i18n").then((m) => m.ensureRetestLocale(locale)).catch(() => undefined),
  ]).then(([module]) => ({ default: module.RetestPanel }));
});

export default function RetestHost() {
  const findingId = useRetestLaunch((state) => state.findingId);
  const closeRetest = useRetestLaunch((state) => state.closeRetest);
  if (!findingId) return null;
  return (
    <Suspense fallback={null}>
      <RetestPanel key={findingId} findingId={findingId} onClose={closeRetest} />
    </Suspense>
  );
}
