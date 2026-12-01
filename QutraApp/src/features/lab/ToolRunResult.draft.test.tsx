import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Database, getDb, setDbForTesting } from "@/lib/db/database";
import { MemoryStorageAdapter } from "@/lib/db/storage";
import type { NativeToolRun } from "@/lib/bridge/types";
import { useDraftLaunch } from "@/features/drafting/launch";
import { ToolRunResult } from "./ToolRunResult";

vi.mock("@/lib/toolForms", () => ({
  toolFormRuns: { output: vi.fn(async (_id: string, name: string) => (name === "stdout.log" ? "8080/tcp open http" : "")) },
}));

/* A finished run's output can be drafted from: it is saved as evidence the
   way "save output" saves it, then the draft opens on that one record. */

const T = 1_700_000_000_000;
const run = (extra: Partial<NativeToolRun> = {}) =>
  ({
    id: "run-1",
    engagementId: "eng",
    state: "succeeded",
    commandPreview: "nmap -sV 10.0.5.12",
    createdAt: T,
    startedAt: T,
    endedAt: T + 1000,
    exitCode: 0,
    bytesOut: 18,
    bytesErr: 0,
    stdoutTail: "",
    stderrTail: "",
    terminationReason: "",
    blockedReason: "",
    ...extra,
  }) as NativeToolRun;

function mount(value: NativeToolRun) {
  render(
    <ToolRunResult run={value} toolName="Nmap" output="text" onStop={() => {}} onShowOutput={() => {}} />,
  );
}

beforeEach(() => setDbForTesting(new Database(new MemoryStorageAdapter())));
afterEach(() => useDraftLaunch.getState().closeDraft());

describe("drafting from a tool run", () => {
  it("saves the output once as evidence and opens the draft on it", async () => {
    mount(run());
    const action = await screen.findByRole("button", { name: "Draft a finding with Qutra" });
    await userEvent.click(action);
    await waitFor(() => expect(useDraftLaunch.getState().request).not.toBeNull());
    const [evidence] = getDb().collection("evidence").getAll();
    expect(evidence).toMatchObject({ runId: "run-1", engagementId: "eng", source: "run:run-1 (stdout)", content: "8080/tcp open http" });
    expect(useDraftLaunch.getState().request).toEqual({ engagementId: "eng", evidenceIds: [evidence.id] });

    useDraftLaunch.getState().closeDraft();
    await userEvent.click(action);
    await waitFor(() => expect(useDraftLaunch.getState().request?.evidenceIds).toEqual([evidence.id]));
    expect(getDb().collection("evidence").getAll()).toHaveLength(1);
  });

  it("is not offered for a run outside an investigation", async () => {
    mount(run({ engagementId: undefined }));
    await screen.findByText("8080/tcp open http");
    expect(screen.queryByRole("button", { name: "Draft a finding with Qutra" })).toBeNull();
  });
});
