import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { Database, getDb, setDbForTesting } from "@/lib/db/database";
import { MemoryStorageAdapter } from "@/lib/db/storage";
import { resetBridgeForTesting, setBridgeForTesting, type DesktopBridge } from "@/lib/bridge";
import { resetRuntime, run } from "@/test/labFixtures";
import { useLabRuntime } from "@/state/labRuntime";
import { RunsOutputSegment } from "./RunsOutputSegment";

/* A run's record holds only the last 64 KB of each stream; the whole of it is
   in the run's log, which Rust reads. Evidence starts where the output does. */

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

const WHOLE = `Starting Nmap\n${"Discovered open port\n".repeat(5000)}Nmap done\n`;
const TAIL = WHOLE.slice(-64 * 1024);

beforeEach(() => {
  setDbForTesting(new Database(new MemoryStorageAdapter()));
  setBridgeForTesting({ mode: "tauri" } as unknown as DesktopBridge);
  const finished = run({
    engagementId: "eng_1",
    state: "succeeded",
    stdoutTail: TAIL,
    bytesOut: WHOLE.length,
    endedAt: 2,
  });
  useLabRuntime.setState({ runs: [finished], selectedRunId: finished.id, subscribed: true });
});

afterEach(() => {
  invoke.mockReset();
  resetRuntime();
  resetBridgeForTesting();
  setDbForTesting(null);
});

async function save() {
  render(
    <MemoryRouter>
      <RunsOutputSegment />
    </MemoryRouter>,
  );
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: /save output/i }));
  });
  await waitFor(() => expect(getDb().collection("evidence").getAll()).toHaveLength(1));
  return getDb().collection("evidence").getAll()[0];
}

it("saves a long output from its beginning, not from where the record's tail starts", async () => {
  invoke.mockResolvedValue(WHOLE);
  const saved = await save();
  expect(invoke).toHaveBeenCalledWith("tool_run_output", {
    runId: useLabRuntime.getState().selectedRunId,
    name: "stdout.log",
  });
  expect(saved.content.startsWith("Starting Nmap")).toBe(true);
  expect(saved.content).toContain("[truncated]");
});

it("says that the beginning is missing when only the tail can be read", async () => {
  invoke.mockRejectedValue("output_missing");
  const saved = await save();
  expect(saved.content.startsWith("[truncated]…\n")).toBe(true);
  // What is left is the end of the output: the summary line is in it.
  expect(saved.content).toContain("Nmap done");
});
