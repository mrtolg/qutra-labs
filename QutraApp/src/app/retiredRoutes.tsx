import { Navigate, type RouteObject } from "react-router-dom";

/* Pages that no longer have a screen. Saved tabs, last-visited routes and
   old links can still name them, so each one lands on Home instead of the
   not-found page. */
const RETIRED_PATHS = ["workspaces", "workspaces/*", "sessions/focus", "files", "github"] as const;

export const retiredRoutes: RouteObject[] = RETIRED_PATHS.map((path) => ({
  path,
  element: <Navigate to="/overview" replace />,
}));
