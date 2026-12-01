import { lazy, Suspense } from "react";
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
  return (
    <div className="page asst-page">
      <h1 className="sr-only">{t("assistant.title")}</h1>
      <div className="jv">
        {historyOpen && <AssistantHistory />}
        <LocalAssistantChat />
      </div>
      {settingsOpen && (
        <Suspense fallback={null}>
          <AssistantSettings />
        </Suspense>
      )}
    </div>
  );
}
