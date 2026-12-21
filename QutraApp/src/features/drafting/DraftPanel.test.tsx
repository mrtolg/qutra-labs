import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { EvidenceSchema, FindingSchema } from "@/domain/findings";
import type { ModelDraft } from "@/domain/drafting";
import type { CompleteOnceFixture } from "@/lib/ai/completeOnce";
import { Database, getDb, setDbForTesting } from "@/lib/db/database";
import { MemoryStorageAdapter } from "@/lib/db/storage";
import { DraftPanel } from "./DraftPanel";

/* The review panel against a canned model answer: what the guard flags is
   said in words, the tester resolves it, and only then can the draft be
   saved, linked to its evidence both ways and marked as a model draft. */

const T = 1_700_000_000_000;
const NMAP = `Nmap 7.94 scan report for 10.0.5.12
PORT     STATE SERVICE VERSION
8080/tcp open  http    Apache httpd 2.4.49 ((Unix))`;
const RESPONSE = `GET /cgi-bin/.%2e/.%2e/etc/passwd HTTP/1.1
HTTP/1.1 200 OK
Server: nginx/1.18.0
root:x:0:0:root:/root:/bin/bash`;

const good: ModelDraft = {
  title: "Path traversal in Apache httpd 2.4.49 on 10.0.5.12",
  severity: "high",
  severityReason: { text: "Unauthenticated requests read /etc/passwd.", cites: ["E2"] },
  description: [{ text: "Port 8080/tcp on 10.0.5.12 runs Apache httpd 2.4.49.", cites: ["E1"] }],
  impact: [{ text: "An attacker can read files the web server can read.", cites: ["E2"] }],
  remediation: [{ text: "Upgrade Apache httpd to a fixed release.", cites: [] }],
  affected: ["10.0.5.12:8080"],
  cwe: [],
};

const UNSUPPORTED = "The scan shows nginx 1.18.0 on port 8080.";
const FAKE_CVE = "The server is vulnerable to CVE-2021-99999.";
const planted: ModelDraft = {
  ...good,
  description: [
    ...good.description,
    { text: UNSUPPORTED, cites: ["E1"] },
    { text: FAKE_CVE, cites: ["E1"] },
  ],
};

function answer(value: ModelDraft | string | { error: string }): void {
  window.__QUTRA_COMPLETE_ONCE__ = (() =>
    typeof value === "string" || "error" in value ? value : JSON.stringify(value)) as CompleteOnceFixture;
}

function Where() {
  const location = useLocation();
  return <p data-testid="where">{`${location.pathname}${location.search}`}</p>;
}

function open(evidenceIds = ["ev-nmap", "ev-http"]) {
  const onClose = vi.fn();
  render(
    <MemoryRouter initialEntries={["/lab"]}>
      <Routes>
        <Route path="*" element={<Where />} />
      </Routes>
      <DraftPanel request={{ engagementId: "eng", evidenceIds }} onClose={onClose} />
    </MemoryRouter>,
  );
  return onClose;
}

const saveButton = () => screen.getByRole("button", { name: "Save as finding" });
const sentence = (text: string) => screen.getByText(text).closest("li") as HTMLElement;

beforeEach(() => {
  setDbForTesting(new Database(new MemoryStorageAdapter()));
  const evidence = (id: string, title: string, content: string, extra: Record<string, unknown> = {}) =>
    EvidenceSchema.parse({ id, title, content, engagementId: "eng", capturedAt: T, createdAt: T, ...extra });
  getDb().collection("evidence").bulkPut([
    evidence("ev-nmap", "nmap -sV 10.0.5.12", NMAP),
    evidence("ev-http", "curl --path-as-is", RESPONSE),
  ]);
});

afterEach(() => {
  delete window.__QUTRA_COMPLETE_ONCE__;
});

describe("the review panel", () => {
  it("shows the evidence as sent and saves a clean draft linked both ways, with its provenance", async () => {
    answer(good);
    const onClose = open();

    expect(await screen.findByText(good.description[0].text)).toBeInTheDocument();
    const sent = screen.getByRole("region", { name: "Evidence sent" });
    expect(within(sent).getByText("nmap -sV 10.0.5.12")).toBeInTheDocument();
    expect(within(sent).getByText("E1")).toBeInTheDocument();
    expect(screen.getByText("Model: fixture")).toBeInTheDocument();
    expect(screen.getByText("Written on this computer")).toBeInTheDocument();
    // General advice is marked, not blocked.
    expect(screen.getByText(/general advice from the model/)).toBeInTheDocument();
    expect(screen.getByText("Every flag is resolved. The finding can be saved.")).toBeInTheDocument();

    await userEvent.click(saveButton());

    const [finding] = getDb().collection("findings").getAll();
    expect(finding.title).toBe(good.title);
    expect(finding.evidenceIds).toEqual(["ev-nmap", "ev-http"]);
    expect(getDb().collection("evidence").get("ev-nmap")?.findingId).toBe(finding.id);
    expect(getDb().collection("evidence").get("ev-http")?.findingId).toBe(finding.id);
    expect(finding.provenance).toMatchObject({ kind: "model_draft", model: "fixture", flagsResolved: 0, edited: false });
    expect(onClose).toHaveBeenCalled();
    expect(screen.getByTestId("where").textContent).toBe(`/lab?e=eng&view=findings&item=${finding.id}`);
  });

  it("leaves a confirmed finding drafted from the same evidence confirmed and supported", async () => {
    answer(good);
    const { unmount } = render(
      <MemoryRouter>
        <DraftPanel request={{ engagementId: "eng", evidenceIds: ["ev-nmap", "ev-http"] }} onClose={() => {}} />
      </MemoryRouter>,
    );
    await screen.findByText(good.description[0].text);
    await userEvent.click(saveButton());
    const first = getDb().collection("findings").getAll()[0]!;
    getDb().collection("findings").patch(first.id, { status: "confirmed" });
    unmount();

    answer(good);
    open();
    const sent = await screen.findByRole("region", { name: "Evidence sent" });
    expect(within(sent).getAllByText(/^Already supports/)).toHaveLength(2);
    await userEvent.click(saveButton());

    const findings = getDb().collection("findings").getAll();
    expect(findings).toHaveLength(2);
    for (const finding of findings) expect(finding.evidenceIds).toEqual(["ev-nmap", "ev-http"]);
    expect(getDb().collection("findings").get(first.id)?.status).toBe("confirmed");
  });

  it("flags a planted unsupported sentence and a fake CVE in words, and blocks saving", async () => {
    answer(planted);
    open();

    expect(await screen.findByText(UNSUPPORTED)).toBeInTheDocument();
    const unsupported = sentence(UNSUPPORTED);
    expect(unsupported.textContent).toContain("Needs your review");
    expect(unsupported.textContent).toContain("1.18.0 does not appear in E1.");
    // The version is in the response, just not in the entry the sentence cites.
    expect(unsupported.textContent).toContain("It appears in E2, not in the cited E1.");
    expect(sentence(FAKE_CVE).textContent).toContain("CVE-2021-99999 is not in the evidence or the dependency audit.");
    // Struck from the record, with the reason.
    const removed = screen.getByRole("heading", { name: "Removed from the draft" }).parentElement!;
    expect(within(removed).getByText("CVE-2021-99999", { selector: "s" })).toBeInTheDocument();

    expect(screen.getByText("Flags to resolve before saving: 2")).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
  });

  it("re-reviews an edited sentence as it is typed, and a removed sentence takes its flags with it", async () => {
    answer(planted);
    open();
    await screen.findByText(UNSUPPORTED);

    await userEvent.click(within(sentence(UNSUPPORTED)).getByRole("button", { name: /^Edit:/ }));
    const area = screen.getByRole("textbox", { name: "Sentence text" });
    await userEvent.clear(area);
    await userEvent.type(area, "The response names another web server.");
    await waitFor(() => expect(screen.queryByText(/1\.18\.0/, { selector: "code" })).toBeNull());
    expect(screen.getByText("Flags to resolve before saving: 1")).toBeInTheDocument();

    await userEvent.click(within(sentence(FAKE_CVE)).getByRole("button", { name: /^Remove:/ }));
    await waitFor(() => expect(saveButton()).toBeEnabled());
    expect(screen.queryByText(FAKE_CVE)).toBeNull();

    await userEvent.click(saveButton());
    const [finding] = getDb().collection("findings").getAll();
    expect(finding.description).toContain("The response names another web server.");
    expect(finding.cve).toEqual([]);
    expect(finding.provenance).toMatchObject({ edited: true, flagsResolved: 0 });
  });

  it("lets the tester mark a flagged sentence as checked, which unblocks it and is recorded", async () => {
    answer(planted);
    open();
    await screen.findByText(UNSUPPORTED);

    await userEvent.click(within(sentence(UNSUPPORTED)).getByRole("button", { name: /^Checked by me:/ }));
    expect(within(sentence(UNSUPPORTED)).getByText("You checked this sentence against the evidence.")).toBeInTheDocument();
    expect(screen.getByText("Flags to resolve before saving: 1")).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();

    await userEvent.click(within(sentence(FAKE_CVE)).getByRole("button", { name: /^Checked by me:/ }));
    expect(saveButton()).toBeEnabled();
    await userEvent.click(saveButton());

    const [finding] = getDb().collection("findings").getAll();
    expect(finding.provenance).toMatchObject({ flagsResolved: 2, edited: false });
    // The fake id never reaches the record, whatever the prose says.
    expect(finding.cve).toEqual([]);
  });

  it("accepts a CVE the investigation's dependency audit reported", async () => {
    getDb()
      .collection("findings")
      .put(
        FindingSchema.parse({
          id: "dep",
          engagementId: "eng",
          title: "log4j",
          sourceTool: "osv-scanner",
          cve: ["CVE-2021-99999"],
          fingerprint: "dep",
          firstSeen: T,
          lastSeen: T,
          createdAt: T,
          updatedAt: T,
        }),
      );
    answer({ ...good, description: [...good.description, { text: FAKE_CVE, cites: ["E1"] }] });
    open();
    await screen.findByText(FAKE_CVE);
    expect(sentence(FAKE_CVE).textContent).not.toContain("Needs your review");
    expect(saveButton()).toBeEnabled();
  });

  it("shows the cited entry when its chip is clicked", async () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    answer(good);
    open();
    await screen.findByText(good.description[0].text);

    await userEvent.click(screen.getAllByRole("button", { name: "Show E2 in the evidence" })[0]);
    const entry = document.getElementById("draft-ev-E2")!;
    expect(scrolled).toHaveBeenCalled();
    expect(entry).toHaveClass("is-shown");
    expect(entry).toHaveFocus();
  });
});

describe("when no draft comes back", () => {
  it.each([
    ["disabled", "Qutra is turned off", "Open model setup"],
    ["engine_not_ready", "No local model is ready", "Open model setup"],
    ["busy", "Qutra is answering a chat", "Draft again"],
    ["timeout", "The model did not answer in time", "Draft again"],
    ["failed", "The draft could not be written", "Draft again"],
  ])("says so for %s", async (code, title, action) => {
    answer({ error: code });
    open();
    expect(await screen.findByRole("heading", { name: title })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: action })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save as finding" })).toBeNull();
  });

  it("offers to deselect evidence when it is too large, and drafts from the rest", async () => {
    const seen: string[] = [];
    window.__QUTRA_COMPLETE_ONCE__ = (input) => {
      seen.push(input.user);
      return seen.length === 1 ? { error: "context_exceeded" } : JSON.stringify(good);
    };
    open();
    expect(await screen.findByRole("heading", { name: "Too much evidence for the local model" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("checkbox", { name: "Keep curl --path-as-is" }));
    await userEvent.click(screen.getByRole("button", { name: "Draft again with 1 entries" }));

    await screen.findByText(good.description[0].text);
    expect(seen[1]).toContain("nmap -sV 10.0.5.12");
    expect(seen[1]).not.toContain("curl --path-as-is");
  });

  it("asks twice for an answer that is not JSON, then says so", async () => {
    let asked = 0;
    window.__QUTRA_COMPLETE_ONCE__ = () => {
      asked += 1;
      return "Sure! Here is your finding:";
    };
    open();
    expect(await screen.findByRole("heading", { name: "The answer was not a readable draft" })).toBeInTheDocument();
    expect(asked).toBe(2);
  });

  it("stops at once on Cancel, shows the time while running, and never shows a late answer", async () => {
    let release: (text: string) => void = () => {};
    window.__QUTRA_COMPLETE_ONCE__ = () => new Promise<string>((resolve) => (release = resolve));
    open();
    expect(await screen.findByText("Qutra is writing the draft from 2 evidence entries.")).toBeInTheDocument();
    expect(screen.getByText("0 s")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("heading", { name: "Drafting cancelled" })).toBeInTheDocument();
    await act(async () => release(JSON.stringify(good)));
    expect(screen.queryByText(good.description[0].text)).toBeNull();
  });

  it("says when the selected evidence is gone", () => {
    answer(good);
    open(["missing"]);
    expect(screen.getByText("The selected evidence is no longer in this investigation.")).toBeInTheDocument();
  });
});
