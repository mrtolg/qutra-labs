import { lazy } from "react";
import { withDeferredCopy } from "@/lib/i18n";
import {
  createHashRouter,
  Navigate,
} from "react-router-dom";
import { AppShell } from "./AppShell";
import { Load } from "./Load";
import { RequireOnboarding } from "./RequireOnboarding";
import { retiredRoutes } from "./retiredRoutes";

/* Heavy routes are lazy-loaded to keep first paint fast. */
const OverviewPage = lazy(withDeferredCopy(() => import("@/features/overview/OverviewPage")));
const ToolsPage = lazy(withDeferredCopy(() => import("@/features/tools/ToolsPage")));
const LabPage = lazy(withDeferredCopy(() => import("@/features/lab/LabPage")));
const OnboardingPage = lazy(withDeferredCopy(() => import("@/features/onboarding/OnboardingPage")));
const NotFoundPage = lazy(withDeferredCopy(() => import("@/features/notfound/NotFoundPage")));

export const router = createHashRouter([
  {
    path: "/onboarding",
    element: (
      <Load>
        <OnboardingPage />
      </Load>
    ),
  },
  {
    path: "/",
    element: (
      <RequireOnboarding>
        <AppShell />
      </RequireOnboarding>
    ),
    children: [
      { index: true, element: <Navigate to="/overview" replace /> },
      { path: "overview", element: <Load><OverviewPage /></Load> },
      ...retiredRoutes,
      { path: "terminal", element: null },
      // The path keeps its stored name: saved workbench tabs point at it.
      { path: "jarvis", element: null },
      { path: "tools", element: <Load><ToolsPage /></Load> },
      { path: "lab", element: <Load><LabPage /></Load> },
      { path: "*", element: <Load><NotFoundPage /></Load> },
    ],
  },
]);
