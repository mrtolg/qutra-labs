import { act, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Database, setDbForTesting } from "@/lib/db/database";
import { MemoryStorageAdapter } from "@/lib/db/storage";
import AssistantPage from "./AssistantPage";
import { useAssistantUi } from "./assistantUi";

vi.mock("./LocalAssistantChat", () => ({ LocalAssistantChat: () => null }));
vi.mock("./AssistantHistory", () => ({ AssistantHistory: () => null }));

/* The Qutra page stays mounted while another page is shown. A modal left open
   in it cannot be seen and takes every click on the page that can. */

beforeEach(() => setDbForTesting(new Database(new MemoryStorageAdapter())));
afterEach(() => {
  useAssistantUi.getState().closeSettings();
  setDbForTesting(null);
});

const open = async () => {
  // One route for every path, as the kept page has.
  const router = createMemoryRouter([{ path: "*", element: <AssistantPage /> }], {
    initialEntries: ["/jarvis"],
  });
  render(<RouterProvider router={router} />);
  act(() => useAssistantUi.getState().openSettings());
  await screen.findByTestId("assistant-settings", {}, { timeout: 5000 });
  return router;
};

it("closes its settings when another page is opened, and does not bring them back", async () => {
  const router = await open();
  await act(() => router.navigate("/overview"));
  expect(screen.queryByTestId("assistant-settings")).toBeNull();
  await act(() => router.navigate("/jarvis"));
  expect(screen.queryByTestId("assistant-settings")).toBeNull();
});

it("opens settings asked for just before the page is shown", async () => {
  const router = createMemoryRouter([{ path: "*", element: <AssistantPage /> }], {
    initialEntries: ["/overview"],
  });
  render(<RouterProvider router={router} />);
  act(() => useAssistantUi.getState().openSettings("model"));
  await act(() => router.navigate("/jarvis"));
  expect(await screen.findByTestId("assistant-settings", {}, { timeout: 5000 })).toBeInTheDocument();
});
