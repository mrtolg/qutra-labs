import { lazy, Suspense, useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { usePreferences } from "@/lib/db/database";
import { useT } from "@/lib/i18n";
import { AssistantHistory } from "./AssistantHistory";
import { useAssistantUi } from "./assistantUi";
import { LocalAssistantChat } from "./LocalAssistantChat";

// Opened on demand, so its code loads then.
const AssistantSettings = lazy(() => import("./AssistantSettings"));

/**
 * The Qutra page: the history of
 * conversations on the left, which the top bar's row shows or hides, and
 * the open conversation beside it — its header, the transcript and the
 * composer. Qutra's own settings open over it from the right.
 */
export default function AssistantPage() {
  const { t } = useT();
  const historyOpen = usePreferences().jarvisHistoryOpen;
  const settingsOpen = useAssistantUi((state) => state.settings !== null);
  const closeSettings = useAssistantUi((state) => state.closeSettings);
  // The page stays mounted, hidden, while another one is shown
  // (KeepAliveSurfaces). A modal open in it, or still loading, would be out of
  // sight and take every click on the page that is shown.
  const shown = useLocation().pathname === "/jarvis";
  const wasShown = useRef(shown);
  useEffect(() => {
    if (wasShown.current && !shown) closeSettings();
    wasShown.current = shown;
  }, [shown, closeSettings]);
  return (
    <div className="page asst-page">
      <h1 className="sr-only">{t("assistant.title")}</h1>
      <div className="jv">
        {historyOpen && <AssistantHistory />}
        <LocalAssistantChat />
      </div>
      {shown && settingsOpen && (
        <Suspense fallback={null}>
          <AssistantSettings />
        </Suspense>
      )}
    </div>
  );
}
