import { useState } from "react";
import { KeyRound, Trash2 } from "lucide-react";
import { useT } from "@/lib/i18n";
import { getDb, useCollection } from "@/lib/db/database";
import { formatNumber } from "@/lib/time";
import { useUi } from "@/state/ui";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ToolLogoSetting } from "@/features/tools/ToolLogoSetting";

export function AdvancedSection() {
  const { t, locale } = useT();
  const toast = useUi((s) => s.toast);
  const openSettings = useUi((s) => s.openSettings);
  const db = getDb();
  const [deleteAllOpen, setDeleteAllOpen] = useState(false);
  const counts = {
    investigations: useCollection("engagements").length,
    targets: useCollection("targets").length,
    findings: useCollection("findings").length,
    evidence: useCollection("evidence").length,
    reports: useCollection("reports").length,
    conversations: useCollection("conversations").length,
    projects: useCollection("workspaces").length,
    tasks: useCollection("tasks").length,
  };

  return (
    <>
      <section className="settings-section">
        {/* Private Lab and the Qutra switches live in Permissions, with
            their state, dates and what turning them off stops. */}
        <div className="setting-row">
          <div>
            <div className="setting-label">{t("settings.advanced.permissionsMoved")}</div>
            <div className="setting-hint">{t("settings.advanced.permissionsMovedHint")}</div>
          </div>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={() => openSettings("permissions")}
          >
            <KeyRound size={13} aria-hidden /> {t("settings.advanced.openPermissions")}
          </button>
        </div>
        <ToolLogoSetting />
        <div className="setting-row">
          <div>
            <div className="setting-label" style={{ color: "var(--danger)" }}>
              {t("settings.deleteAll")}
            </div>
          </div>
          <button
            type="button"
            className="btn btn--danger-outline"
            onClick={() => setDeleteAllOpen(true)}
          >
            <Trash2 size={13} aria-hidden /> {t("action.delete")}
          </button>
        </div>
      </section>

      <ConfirmDialog
        open={deleteAllOpen}
        title={t("settings.deleteAll")}
        body={t(
          "settings.deleteAllBody",
          Object.fromEntries(
            Object.entries(counts).map(([name, count]) => [name, formatNumber(count, locale)]),
          ),
        )}
        confirmLabel={t("action.delete")}
        danger
        typeToConfirm="DELETE"
        onClose={() => setDeleteAllOpen(false)}
        onConfirm={async () => {
          setDeleteAllOpen(false);
          try {
            await db.deleteEverything();
          } catch {
            toast({ kind: "danger", messageKey: "settings.deleteAllFailed" });
            return;
          }
          toast({ kind: "info", messageKey: "settings.deleteAllDone" });
          window.location.hash = "#/onboarding";
          window.location.reload();
        }}
      >
        <p>{t("settings.deleteAllAlso")}</p>
        <p>{t("settings.deleteAllStays")}</p>
        <p>{t("settings.deleteAllHow", { section: t("settings.importExport") })}</p>
      </ConfirmDialog>
    </>
  );
}
