import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/lib/time", () => ({ now: () => 1_760_000_000_000 }));

import { EvidenceSchema, FindingSchema } from "@/domain/findings";
import { EngagementSchema } from "@/domain/lab";
import { getDb, Database, setDbForTesting, useCollection } from "@/lib/db/database";
import { MemoryStorageAdapter } from "@/lib/db/storage";
import { useUi } from "@/state/ui";
import { useSummaryRuns } from "./clientReport";
import { LabReport } from "./LabReport";

/* The executive summary: written by the tester, or drafted from the report's
   findings and used only once every flagged sentence is settled. */

const T = 1_760_000_000_000;

function Report() {
  const engagement = useCollection("engagements").find((e) => e.id === "eng-1");
  return (
    <MemoryRouter>
      <LabReport engagement={engagement} targets={[]} />
    </MemoryRouter>
  );
}

const saved = () => getDb().collection("engagements").get("eng-1")!.clientReport;
const summary = () => screen.getByRole("textbox", { name: "Summary text" });
const preview = () => screen.getByTestId("lab-report-preview").textContent ?? "";
const draftWith = (answer: () => string | { error: "busy" | "engine_not_ready" } | Promise<string>) => {
  window.__QUTRA_COMPLETE_ONCE__ = answer;
};
const answer = (...sentences: { text: string; cites: string[] }[]) => JSON.stringify({ sentences });

beforeEach(() => {
  setDbForTesting(new Database(new MemoryStorageAdapter()));
  const db = getDb();
  db.collection("engagements").put(EngagementSchema.parse({ id: "eng-1", title: "Home Lab", createdAt: T, updatedAt: T }));
  db.collection("findings").put(
    FindingSchema.parse({
      id: "f-1",
      engagementId: "eng-1",
      title: "Open SSH",
      description: "Port 22/tcp answers from the internet.",
      severity: "high",
      status: "confirmed",
      fingerprint: "fp-1",
      evidenceIds: ["ev-1"],
      firstSeen: T,
      lastSeen: T,
      createdAt: T,
      updatedAt: T,
    }),
  );
  db.collection("evidence").put(
    EvidenceSchema.parse({ id: "ev-1", findingId: "f-1", engagementId: "eng-1", title: "nmap", capturedAt: T, createdAt: T }),
  );
});

afterEach(() => {
  delete window.__QUTRA_COMPLETE_ONCE__;
  useSummaryRuns.setState({ runs: {} });
  useUi.setState({ toasts: [] });
  setDbForTesting(null);
});

describe("the report's executive summary", () => {
  it("is saved with the investigation when the tester leaves the field, and opens the report", async () => {
    render(<Report />);
    await userEvent.type(summary(), "One service is exposed.");
    await userEvent.type(screen.getByRole("textbox", { name: /Prepared by/ }), "A. Tester");
    await userEvent.tab();

    expect(saved()).toMatchObject({ summary: "One service is exposed.", preparedBy: "A. Tester" });
    expect(saved()?.draftedWith).toBeUndefined();
    expect(preview()).toContain("## Executive summary\n\nOne service is exposed.");
    expect(preview()).toContain("- **Prepared by:** A. Tester");
  });

  it("is saved when the view closes with the field still focused", async () => {
    const view = render(<Report />);
    await userEvent.type(summary(), "Half a thought");
    view.unmount();
    expect(saved()?.summary).toBe("Half a thought");
  });

  it("holds a draft back until each flagged sentence is settled, then adds it after the tester's text", async () => {
    draftWith(() =>
      answer(
        { text: "SSH answers from the internet.", cites: ["F1"] },
        { text: "The server runs OpenSSH 9.6.", cites: ["F1"] },
        { text: "Access should be limited.", cites: [] },
      ),
    );
    render(<Report />);
    await userEvent.type(summary(), "Mine.");
    await userEvent.click(screen.getByRole("button", { name: "Draft with Qutra" }));

    const draft = await screen.findByRole("group", { name: "Drafted by fixture. Each sentence names the findings it rests on." });
    expect(within(draft).getAllByText("Rests on: Open SSH")).toHaveLength(2);
    expect(within(draft).getByText("“9.6” is not in the findings it cites.")).toBeInTheDocument();
    expect(within(draft).getByText("Names no finding it rests on.")).toBeInTheDocument();
    const use = within(draft).getByRole("button", { name: "Use these sentences" });
    expect(use).toBeDisabled();
    // Nothing of the draft is in the report yet.
    expect(preview()).not.toContain("SSH answers from the internet.");

    await userEvent.click(within(draft).getByRole("button", { name: "Remove: Sentence 2" }));
    await userEvent.click(within(draft).getByRole("button", { name: "Checked by me: Sentence 3" }));
    await userEvent.click(use);

    expect(summary()).toHaveValue("Mine.\n\nSSH answers from the internet. Access should be limited.");
    expect(summary()).toHaveFocus();
    expect(saved()).toMatchObject({ draftedWith: "fixture" });
    expect(preview()).toContain("Access should be limited.");
    expect(screen.queryByRole("group", { name: /^Drafted by/ })).not.toBeInTheDocument();
  });

  it("reviews a sentence again after an edit, checked or not", async () => {
    draftWith(() => answer({ text: "The server runs OpenSSH 9.6.", cites: ["F1"] }));
    render(<Report />);
    await userEvent.click(screen.getByRole("button", { name: "Draft with Qutra" }));
    const field = await screen.findByRole("textbox", { name: "Sentence 1" });
    const use = screen.getByRole("button", { name: "Use these sentences" });

    await userEvent.click(screen.getByRole("button", { name: "Checked by me: Sentence 1" }));
    expect(use).toBeEnabled();
    await userEvent.type(field, " Port 80/tcp too.");
    expect(use).toBeDisabled();
    await userEvent.clear(field);
    await userEvent.type(field, "Port 22/tcp is exposed.");
    expect(use).toBeEnabled();
  });

  it("says why there is no draft, and drops an answer that arrives after Stop", async () => {
    draftWith(() => ({ error: "engine_not_ready" }));
    render(<Report />);
    const button = screen.getByRole("button", { name: "Draft with Qutra" });
    await userEvent.click(button);
    expect(await screen.findByRole("alert")).toHaveTextContent("The local model is not ready.");

    let release = (_: string) => {};
    draftWith(() => new Promise<string>((resolve) => (release = resolve)));
    await userEvent.click(button);
    await userEvent.click(screen.getByRole("button", { name: "Stop" }));
    release(answer({ text: "Late.", cites: ["F1"] }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Drafting stopped."));
    expect(screen.queryByRole("group", { name: /^Drafted by/ })).not.toBeInTheDocument();
  });

  it("keeps a draft under review, with its edits, when the tester leaves and comes back", async () => {
    draftWith(() => answer({ text: "SSH is open.", cites: ["F1"] }, { text: "Port 22/tcp answers.", cites: ["F1"] }));
    const view = render(<Report />);
    await userEvent.click(screen.getByRole("button", { name: "Draft with Qutra" }));
    await userEvent.type(await screen.findByRole("textbox", { name: "Sentence 1" }), " Close it.");
    await userEvent.click(screen.getByRole("button", { name: "Remove: Sentence 2" }));
    view.unmount();

    render(<Report />);
    expect(screen.getByRole("textbox", { name: "Sentence 1" })).toHaveValue("SSH is open. Close it.");
    await userEvent.click(screen.getByRole("button", { name: "Put back: Sentence 2" }));
    expect(screen.getByRole("textbox", { name: "Sentence 2" })).toBeEnabled();
  });

  it("keeps an answer that arrives while the tester is on another view", async () => {
    let release = (_: string) => {};
    draftWith(() => new Promise<string>((resolve) => (release = resolve)));
    const view = render(<Report />);
    await userEvent.click(screen.getByRole("button", { name: "Draft with Qutra" }));
    view.unmount();
    release(answer({ text: "SSH is open.", cites: ["F1"] }));
    await waitFor(() => expect(saved()?.draft?.sentences).toHaveLength(1));

    render(<Report />);
    expect(screen.getByRole("textbox", { name: "Sentence 1" })).toHaveValue("SSH is open.");
  });

  it("takes back a discarded or used draft without touching what was typed since", async () => {
    draftWith(() => answer({ text: "SSH is open.", cites: ["F1"] }));
    render(<Report />);
    const undo = () => act(() => useUi.getState().toasts.at(-1)!.onAction!());
    await userEvent.type(summary(), "Mine.");
    await userEvent.click(screen.getByRole("button", { name: "Draft with Qutra" }));

    await userEvent.click(await screen.findByRole("button", { name: "Discard draft" }));
    expect(screen.queryByRole("textbox", { name: "Sentence 1" })).not.toBeInTheDocument();
    undo();
    expect(screen.getByRole("textbox", { name: "Sentence 1" })).toHaveValue("SSH is open.");

    await userEvent.click(screen.getByRole("button", { name: "Use these sentences" }));
    expect(summary()).toHaveValue("Mine.\n\nSSH is open.");
    undo();
    expect(summary()).toHaveValue("Mine.");
    expect(saved()?.draftedWith).toBeUndefined();

    await userEvent.click(screen.getByRole("button", { name: "Use these sentences" }));
    await userEvent.type(summary(), " More.");
    await userEvent.tab();
    undo();
    expect(summary()).toHaveValue("Mine.\n\nSSH is open. More.");
  });

  it("offers no draft while the report holds no findings", () => {
    getDb().collection("evidence").remove("ev-1");
    render(<Report />);
    expect(screen.getByRole("button", { name: "Draft with Qutra" })).toBeDisabled();
    expect(screen.getByText(/The report holds no findings yet/)).toBeInTheDocument();
  });
});
