import { useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { useUi } from "@/state/ui";
import { usePreferences } from "@/lib/db/database";
import { getBridge } from "@/lib/bridge";
import { useTerminalTabs } from "@/features/terminal/terminalTabs";
import type { PaletteAction } from "./commands";
import { toggleContextPanel } from "./context/panelState";

/**
 * The one handler for every command action, shared by the palette, the
 * shortcuts and Home: a second entry point must not grow its own, looser copy
 * of the guards below.
 */
export function useRunCommand(): (action: PaletteAction) => void {
  const navigate = useNavigate();
  const prefs = usePreferences();

  return useCallback(
    (action: PaletteAction) => {
      if (action === "new-terminal") {
        // A shell tab only where one can run. Otherwise Work itself says why
        // (browser build, or Private Lab not enabled) — never a fake tab.
        if (getBridge().terminal.available() && prefs.privateToolsEnabled) {
          useTerminalTabs.getState().openShellTab("pwsh");
        }
        navigate("/terminal");
      } else if (action === "toggle-context-panel") {
        toggleContextPanel();
      } else if (action === "new-engagement") {
        // The Lab asks for the name and folder first; nothing is made until then.
        navigate("/lab?new=1");
      } else if (action === "open-settings") {
        useUi.getState().openSettings();
      }
    },
    [navigate, prefs.privateToolsEnabled],
  );
}
