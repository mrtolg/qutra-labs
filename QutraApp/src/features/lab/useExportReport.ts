import type { Engagement } from "@/domain/lab";
import type { ReportFormat } from "@/domain/report/record";
import type { ReportOptions } from "@/domain/report/select";
import { useT, type Locale } from "@/lib/i18n";
import { useUi } from "@/state/ui";
import { exportEngagementReport } from "./exportReport";
import { reportWords } from "./reportBuild";

/** What Word checks the document's spelling against. */
const DOCUMENT_LANGUAGE: Record<Locale, string> = {
  en: "en-GB",
  tr: "tr-TR",
  de: "de-DE",
  es: "es-ES",
  fr: "fr-FR",
  it: "it-IT",
};

/** Export the engagement's report and say where it went: into its folder,
    with a way to open it, or to the browser's download. */
export function useExportReport(): (engagement: Engagement, format: ReportFormat, options: ReportOptions) => void {
  const { t, locale } = useT();
  const toast = useUi((s) => s.toast);
  return (engagement, format, options) =>
    void exportEngagementReport(engagement, {
      format,
      options,
      words: reportWords(t, locale),
      fileWord: t("lab.report.fileWord"),
      language: DOCUMENT_LANGUAGE[locale as Locale] ?? "en-GB",
    }).then(
      (saved) =>
        toast(
          saved.folder
            ? {
                kind: "success",
                messageKey: "lab.report.savedToFolder",
                params: { name: saved.fileName },
                actionKey: "lab.folder.open",
                onAction: () => void saved.openFolder(),
              }
            : { kind: "success", messageKey: "lab.report.exported" },
        ),
      () => toast({ kind: "danger", messageKey: "lab.report.exportFailed" }),
    );
}
