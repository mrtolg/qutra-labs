import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { retiredRoutes } from "./retiredRoutes";

function landing(path: string) {
  const router = createMemoryRouter(
    [
      ...retiredRoutes,
      { path: "/overview", element: <p>Home</p> },
      { path: "*", element: <p>Not found</p> },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router.state.location.pathname;
}

describe("retired routes", () => {
  it.each([
    "/workspaces",
    "/workspaces/ws-1",
    "/workspaces/ws-1/tasks",
    "/files",
    "/github",
    "/sessions/focus",
  ])("%s lands on Home, never on the not-found page", (path) => {
    expect(landing(path)).toBe("/overview");
    expect(screen.getByText("Home")).toBeTruthy();
    expect(screen.queryByText("Not found")).toBeNull();
  });
});
