import type { MessageKey } from "@/lib/i18n";

/** Words for Rust's code, from a refused call or a run that ended. A code
    with no words here gets the general one: some carry the system's own
    text and are not shown as they came. */
export function fileRunErrorKey(code: string | undefined): MessageKey {
  switch (code) {
    case "file_changed":
      return "lab.analysis.error.fileChanged";
    case "file_missing":
      return "lab.analysis.error.fileMissing";
    case "unknown_file":
      return "lab.analysis.error.fileUnknown";
    case "busy":
      return "lab.analysis.error.busy";
    case "no_engagement_folder":
      return "lab.analysis.error.noFolder";
    case "tool_not_installed":
    case "tool_not_registered":
    case "unknown_tool":
      return "lab.analysis.error.toolMissing";
    // These two arrive as a refused call, or as a blocked run's reason.
    case "tool_identity_changed":
      return "lab.analysis.error.toolChanged";
    case "tool_disabled":
      return "lab.analysis.error.toolDisabled";
    case "tool_path_missing":
      return "lab.analysis.error.toolGone";
    case "tool_not_for_kind":
      return "lab.analysis.error.notForKind";
    case "private_tools_consent_required":
    case "consent_revoked":
      return "lab.analysis.error.consent";
    case "file_too_large":
      return "lab.analysis.error.tooLarge";
    case "input_too_large":
      return "lab.analysis.error.pathTooLong";
    case "input_not_delivered":
      return "lab.analysis.error.notDelivered";
    case "rules_required":
    case "rules_not_text":
      return "lab.analysis.error.rules";
    case "unknown_rules_file":
      return "lab.analysis.error.rulesUnknown";
    case "rules_too_large":
      return "lab.analysis.error.rulesTooLarge";
    case "rules_include_not_allowed":
      return "lab.analysis.error.rulesInclude";
    case "run_ledger_read_only":
      return "lab.analysis.error.ledgerReadOnly";
    case "run_ledger_backup_failed":
      return "lab.analysis.error.ledgerBackup";
    case "concurrency_limit_reached":
    case "exclusive_run_active":
      return "lab.analysis.error.toolBusy";
    case "timeout":
      return "lab.analysis.error.timeout";
    case "run_wait_timeout":
      return "lab.analysis.error.waitTimeout";
    case "spawn_failed":
      return "lab.analysis.error.spawnFailed";
    case "elevation_required":
      return "lab.analysis.error.elevation";
    case "external_tool_failed":
      return "lab.analysis.error.toolCrashed";
    case "non_zero_exit":
      return "lab.analysis.error.toolFailed";
    case "output_unreadable":
      return "lab.analysis.error.unreadable";
    case "user_cancelled":
    case "emergency_stop":
      return "lab.analysis.error.cancelled";
    // A run that was live when Qutra Labs closed, found at the next start.
    case "app_restarted":
      return "lab.analysis.error.appRestarted";
    default:
      return "lab.analysis.error.failed";
  }
}
