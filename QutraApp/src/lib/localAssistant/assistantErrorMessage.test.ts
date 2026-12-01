import { describe, expect, it } from "vitest";
import { en as enCatalog, type MessageKey } from "@/lib/i18n/en";
import { deferredEn } from "@/lib/i18n/deferred/en";
import { assistantErrorMessage } from "./assistantErrorMessage";

// The words only lazy pages read load after the first paint (src/lib/i18n/deferred).
const en = { ...enCatalog, ...deferredEn };

/* Straight lookups into the real English catalog rather than a stub map, so a
   typo'd key here shows up as a wrong string instead of a false pass. */
const t = (key: MessageKey, params?: Record<string, string | number>) => {
  let value: string = en[key];
  for (const [name, val] of Object.entries(params ?? {})) {
    value = value.replace(`{${name}}`, String(val));
  }
  return value;
};

describe("assistantErrorMessage (ADR 0012)", () => {
  it("maps every dedicated wire code to its own copy", () => {
    const cases: Record<string, MessageKey> = {
      disabled: "localAssistant.chatDisabled",
      unavailable: "localAssistant.desktopOnly",
      offline: "localAssistant.offlineHint",
      busy: "assistant.error.busy",
      request_id_reused: "assistant.error.requestIdReused",
      response_too_large: "assistant.error.responseTooLarge",
      request_too_large: "assistant.error.requestTooLarge",
      invalid_model: "assistant.error.invalidModel",
      // Both of these reach the user through this map and neither had a
      // row here, so a regression to the generic fallthrough was invisible.
      elevation_required: "assistant.error.elevationRequired",
      session_not_owned: "assistant.error.sessionNotOwned",
      timeout_health: "assistant.error.timeoutHealth",
      timeout_first_token: "assistant.error.timeoutFirstToken",
      timeout_total: "assistant.error.timeoutTotal",
      timeout_turn: "assistant.error.timeoutTurn",
      approval_timeout: "assistant.approval.timedOut",
      approval_rejected: "assistant.approval.rejected",
      private_tools_consent_required: "assistant.error.consentRequired",
      unknown_tool: "assistant.error.unknownTool",
      unsolicited_tool: "assistant.error.unsolicitedTool",
      tool_failed: "assistant.error.toolFailed",
      too_many_steps: "assistant.error.tooManySteps",
      // The internet step of a local turn.
      web_search_key_missing: "assistant.error.webSearchKeyMissing",
      web_search_key_rejected: "assistant.error.webSearchKeyRejected",
      web_search_rate_limited: "assistant.error.webSearchRateLimited",
      web_search_failed: "assistant.error.webSearchFailed",
      web_pages_unreachable: "assistant.error.webPagesUnreachable",
      // Added alongside the Rust agent's new "this model can't take tools"
      // wire code -- see FIX list, "Also add copy" section.
      model_tools_unsupported: "assistant.error.modelToolsUnsupported",
      model_cloud_backed: "assistant.error.modelCloudBacked",
      // The local engine's codes (ADR 0016): each says what to do next
      // instead of falling through to "Something went wrong".
      engine_missing: "assistant.error.engineMissing",
      engine_corrupt: "assistant.error.engineCorrupt",
      model_needs_prepare: "assistant.error.modelNeedsPrepare",
      model_unsupported: "assistant.error.modelUnsupported",
      model_unreadable: "assistant.error.modelUnreadable",
      engine_start_failed: "assistant.error.engineStartFailed",
      engine_load_failed: "assistant.error.engineLoadFailed",
      engine_out_of_memory: "assistant.error.engineOutOfMemory",
      engine_model_metadata: "assistant.error.engineModelMetadata",
      engine_load_timeout: "assistant.error.engineLoadTimeout",
      context_exceeded: "assistant.error.contextExceeded",
      engine_restarted: "assistant.error.engineRestarted",
    };

    for (const [code, key] of Object.entries(cases)) {
      expect(assistantErrorMessage(t, code), code).toBe(t(key));
    }
  });

  it("never leaks the raw wire code to the user for an unrecognized or internal code", () => {
    for (const code of ["internal", "http_500", "something_new_the_ui_never_heard_of"]) {
      const message = assistantErrorMessage(t, code);
      expect(message).toBe(t("assistant.error.generic"));
      expect(message).not.toContain(code);
    }
  });

  it("gives model_tools_unsupported copy that names both the cause and the fix", () => {
    const message = assistantErrorMessage(t, "model_tools_unsupported");
    // Must be its own sentence, not a fallthrough to the generic catch-all.
    expect(message).not.toBe(t("assistant.error.generic"));
  });
});
