import { lazy, useEffect, useState } from "react";
import { withDeferredCopy } from "@/lib/i18n";
import { Outlet, useLocation } from "react-router-dom";
import { ErrorBoundary } from "@/app/ErrorBoundary";
import { Load } from "@/app/Load";
import TerminalPage from "@/features/terminal/TerminalPage";
import { closeManagedTerminals } from "@/features/terminal/managedTerminals";

/* Qutra mounts on its first visit anyway, so its code loads then too,
   outside the first-paint bundle. */
const AssistantPage = lazy(withDeferredCopy(() => import("@/features/assistant/AssistantPage")));

/* Terminal and assistant turns must outlive the route that first showed
   them. Unmount of a retained owner is not navigation, and it
   is not by itself app quit or Private Lab revocation. Tab close, an error
   boundary taking over a retained owner, and owner teardown still dispose.
   Private Lab revoke closes managed PTYs even when Terminal was never
   visited. Orderly shutdown reuses abandonPreviousRendererWork. */

export function KeepAliveSurfaces() {
  const { pathname } = useLocation();
  const [mounted, setMounted] = useState({
    terminal: pathname === "/terminal",
    // The route keeps its stored name: saved workbench tabs point at /jarvis.
    assistant: pathname === "/jarvis",
  });

  const terminalActive = pathname === "/terminal";
  const assistantActive = pathname === "/jarvis";

  if (terminalActive && !mounted.terminal) {
    setMounted((current) => ({ ...current, terminal: true }));
  }
  if (assistantActive && !mounted.assistant) {
    setMounted((current) => ({ ...current, assistant: true }));
  }

  const terminalMounted = mounted.terminal || terminalActive;
  const assistantMounted = mounted.assistant || assistantActive;

  useEffect(() => {
    if (!terminalActive) return;
    const frame = requestAnimationFrame(() => {
      window.dispatchEvent(new Event("resize"));
    });
    return () => cancelAnimationFrame(frame);
  }, [terminalActive]);

  return (
    <>
      {terminalMounted && (
        <div
          className="keep-alive-page"
          hidden={!terminalActive}
          data-testid="keepalive-terminal"
        >
          <ErrorBoundary
            onError={() => {
              void closeManagedTerminals();
            }}
          >
            <TerminalPage />
          </ErrorBoundary>
        </div>
      )}
      {assistantMounted && (
        <div
          className="keep-alive-page"
          hidden={!assistantActive}
          data-testid="keepalive-assistant"
        >
          <ErrorBoundary>
            <Load>
              <AssistantPage />
            </Load>
          </ErrorBoundary>
        </div>
      )}
      {terminalActive || assistantActive ? null : (
        <ErrorBoundary>
          <Outlet />
        </ErrorBoundary>
      )}
    </>
  );
}
