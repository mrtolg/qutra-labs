import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EvidenceSchema, FindingSchema, RetestDraftSchema, type Evidence } from "@/domain/findings";
import { AuthorizationScopeSchema, EngagementSchema } from "@/domain/lab";
import type { CompleteOnceFixture } from "@/lib/ai/completeOnce";
import type { HttpReport } from "@/lib/builtinTools";
import { Database, getDb, setDbForTesting } from "@/lib/db/database";
import { MemoryStorageAdapter } from "@/lib/db/storage";
import { translateBuiltin, type AnyKey } from "@/features/tools/builtin/i18n";
import { httpText } from "@/features/tools/builtin/summaries";
import { RetestPanel } from "./RetestPanel";
import { recordRetest } from "./save";

/* The retest panel against canned check answers and a canned model: what
   is sent again, what the scope stops, the diff, the manual path, the
   drafted note, and what recording the outcome writes. */

const T = Date.parse("2026-11-20T10:00:00Z");
const TARGET = "https://app.example.com/";
const en = (key: string, params?: Record<string, string | number>) => translateBuiltin("en", key as AnyKey, params);

const report = (hsts: string, level: "pass" | "warn"): HttpReport => ({
  requested: TARGET,
  finalUrl: TARGET,
  status: 200,
  hops: [],
  stopped: null,
  headers: [],
  checks: [
    { id: "https", level: "pass", value: null, notes: [] },
    { id: "hsts", level, value: hsts, notes: level === "warn" ? ["shortMaxAge"] : [] },
    { id: "nosniff", level: "pass", value: "nosniff", notes: [] },
  ],
  cookies: [],
  cspDirectives: [],
  counts: { pass: 2, warn: 0, fail: 0, info: 0 },
  checkedAt: T,
});

const calls: string[] = [];

function seed(evidence: Partial<Evidence>[], status: "mitigated" | "confirmed" = "mitigated") {
  const db = getDb();
  db.collection("engagements").put(EngagementSchema.parse({ id: "eng1", title: "Example Corp", scopeId: "sc1", createdAt: T, updatedAt: T }));
  db.collection("authorizationScopes").put(
    AuthorizationScopeSchema.parse({ id: "sc1", engagementId: "eng1", allowedTargets: ["example.com"], testerAck: true, revision: 3, createdAt: T, updatedAt: T }),
  );
  db.collection("findings").put(
    FindingSchema.parse({
      id: "fnd1",
      engagementId: "eng1",
      title: "Short HSTS max-age",
      status,
      fingerprint: "manual:fnd1",
      firstSeen: T,
      lastSeen: T,
      evidenceIds: evidence.map((e) => e.id),
      createdAt: T,
      updatedAt: T,
    }),
  );
  db.collection("evidence").bulkPut(
    evidence.map((fields) => EvidenceSchema.parse({ engagementId: "eng1", findingId: "fnd1", capturedAt: T, createdAt: T, ...fields })),
  );
}

const builtinEvidence = (target = TARGET): Partial<Evidence> => ({
  id: "ev_http",
  title: `HTTP · ${target}`,
  content: httpText(en, report("max-age=86400", "warn")),
  source: "builtin:http",
  check: { tool: "http", target, scopeRevision: 2 },
});

function open() {
  const onClose = vi.fn();
  render(<RetestPanel findingId="fnd1" onClose={onClose} />);
  return { onClose, dialog: screen.getByRole("dialog", { name: "Retest" }) };
}

beforeEach(() => {
  setDbForTesting(new Database(new MemoryStorageAdapter()));
  calls.length = 0;
  window.__QUTRA_BUILTIN_FIXTURES__ = {
    builtin_http: (args: Record<string, unknown>) => {
      calls.push(String(args.target));
      return report("max-age=31536000", "pass");
    },
  };
});

afterEach(() => {
  setDbForTesting(null);
  delete window.__QUTRA_BUILTIN_FIXTURES__;
  delete window.__QUTRA_COMPLETE_ONCE__;
});

describe("RetestPanel", () => {
  it("runs a built-in check again, shows the diff, and records the outcome with the status change", async () => {
    seed([builtinEvidence()]);
    const { onClose, dialog } = open();
    const check = await within(dialog).findByTestId("retest-check");
    expect(check).toHaveTextContent("The scope has changed since this evidence was collected (revision 2, now 3).");

    await userEvent.click(within(dialog).getByRole("button", { name: "Run checks again" }));
    const diff = await within(dialog).findByRole("region", { name: `Before and after: HTTP · ${TARGET}` });
    expect(calls).toEqual([TARGET]);
    expect(diff).toHaveTextContent("Lines added: 1, removed: 1");
    expect(within(check).getByText("Ran")).toBeInTheDocument();

    const kept = getDb().collection("evidence").getAll().find((e) => e.id !== "ev_http")!;
    expect(kept).toMatchObject({ findingId: "fnd1", source: "builtin:http", check: { tool: "http", target: TARGET, scopeRevision: 3 } });
    expect(kept.title).toMatch(/^HTTP · https:\/\/app\.example\.com\/ · \d{4}-\d{2}-\d{2}$/);
    expect(getDb().collection("findings").get("fnd1")?.evidenceIds).toEqual(["ev_http", kept.id]);

    const record = within(dialog).getByRole("button", { name: "Record retest" });
    expect(record).toBeDisabled();
    await userEvent.click(within(dialog).getByRole("radio", { name: /^Fixed/ }));
    await userEvent.type(within(dialog).getByRole("textbox", { name: "Note" }), "HSTS now lasts a year.");
    await userEvent.click(record);

    const [retest] = getDb().collection("retests").getAll();
    expect(retest).toMatchObject({
      findingId: "fnd1",
      engagementId: "eng1",
      outcome: "fixed",
      note: "HSTS now lasts a year.",
      before: ["ev_http"],
      after: [kept.id],
      checks: [{ tool: "http", target: TARGET, state: "ok" }],
      scopeRevision: 3,
    });
    const finding = getDb().collection("findings").get("fnd1")!;
    expect(finding.status).toBe("verified");
    expect(finding.history.at(-1)).toMatchObject({ from: "mitigated", to: "verified", note: "retest_fixed" });
    expect(onClose).toHaveBeenCalled();
  });

  it("says the scope no longer allows a target, sends nothing, and records the refusal", async () => {
    seed([builtinEvidence("https://other.test/")]);
    const { dialog } = open();
    const check = await within(dialog).findByTestId("retest-check");
    expect(check).toHaveTextContent("Today's scope does not allow this target");

    await userEvent.click(within(dialog).getByRole("button", { name: "Run checks again" }));
    await within(check).findByText("Refused");
    expect(calls).toEqual([]);
    await userEvent.click(within(dialog).getByRole("radio", { name: /^Not fixed/ }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Record retest" }));
    expect(getDb().collection("retests").getAll()[0].checks).toEqual([
      { tool: "http", target: "https://other.test/", state: "refused", errorCode: "out_of_scope" },
    ]);
    expect(getDb().collection("findings").get("fnd1")?.status).toBe("reopened");
  });

  it("keeps one piece of evidence when a second run gives the same output", async () => {
    seed([builtinEvidence()]);
    const { dialog } = open();
    await userEvent.click(await within(dialog).findByRole("button", { name: "Run checks again" }));
    await within(dialog).findByTestId("retest-diff");
    await userEvent.click(within(dialog).getByRole("button", { name: "Run again" }));
    await waitFor(() => expect(calls).toHaveLength(2));
    await within(dialog).findByTestId("retest-diff");
    expect(getDb().collection("evidence").getAll()).toHaveLength(2);
  });

  it("stops a request still running when the panel closes", async () => {
    seed([builtinEvidence()]);
    const cancelled: string[] = [];
    let sent = "";
    window.__QUTRA_BUILTIN_FIXTURES__ = {
      builtin_http: (args: Record<string, unknown>) => {
        sent = String(args.requestId);
        return new Promise(() => undefined);
      },
      builtin_cancel: (args: Record<string, unknown>) => {
        cancelled.push(String(args.requestId));
        return true;
      },
    };
    const { unmount } = render(<RetestPanel findingId="fnd1" onClose={vi.fn()} />);
    await userEvent.click(await screen.findByRole("button", { name: "Run checks again" }));
    await waitFor(() => expect(sent).not.toBe(""));
    unmount();
    expect(cancelled).toEqual([sent]);
  });

  it("says why a check failed in words, not as a code", async () => {
    seed([builtinEvidence()]);
    window.__QUTRA_BUILTIN_FIXTURES__ = { builtin_http: { error: "os_error_10060" } };
    const { dialog } = open();
    await userEvent.click(await within(dialog).findByRole("button", { name: "Run checks again" }));
    const alert = await within(dialog).findByRole("alert");
    expect(alert).toHaveTextContent(en("builtin.error.unknown"));
    expect(alert).not.toHaveTextContent("os_error_10060");
  });

  it("says what each check sends, and under which scope decision, before it runs", async () => {
    seed([builtinEvidence()]);
    const { dialog } = open();
    const check = await within(dialog).findByTestId("retest-check");
    expect(check).toHaveTextContent(TARGET);
    expect(check).toHaveTextContent("One GET request to this address");
    expect(check).toHaveTextContent("Allowed · in scope");
    expect(calls).toEqual([]);
  });

  it("keeps an unfinished retest when the panel closes, with the old output still before the new", async () => {
    seed([builtinEvidence()]);
    const first = render(<RetestPanel findingId="fnd1" onClose={vi.fn()} />);
    await userEvent.click(await screen.findByRole("button", { name: "Run checks again" }));
    await screen.findByTestId("retest-diff");
    await userEvent.click(screen.getByRole("radio", { name: /^Partly fixed/ }));
    await userEvent.type(screen.getByRole("textbox", { name: "Note" }), "The API host is lef");
    await userEvent.type(screen.getByRole("textbox", { name: "New evidence" }), "half a sen");
    first.unmount();

    const { dialog } = open();
    expect(await within(dialog).findByText(/not recorded yet/)).toBeInTheDocument();
    expect(within(dialog).getByRole("radio", { name: /^Partly fixed/ })).toBeChecked();
    expect(within(dialog).getByRole("textbox", { name: "Note" })).toHaveValue("The API host is lef");
    expect(within(dialog).getByRole("textbox", { name: "New evidence" })).toHaveValue("half a sen");
    expect(await within(dialog).findByTestId("retest-diff")).toHaveTextContent("Lines added: 1, removed: 1");
    expect(calls).toHaveLength(1);

    await userEvent.click(within(dialog).getByRole("button", { name: "Record retest" }));
    const [retest] = getDb().collection("retests").getAll();
    expect(retest).toMatchObject({ before: ["ev_http"], checks: [{ state: "ok" }] });
    expect(retest.after).toHaveLength(1);
    expect(getDb().collection("retestDrafts").getAll()).toEqual([]);
  });

  it("starts over when asked, and can take that back", async () => {
    seed([builtinEvidence()]);
    getDb().collection("retestDrafts").put(RetestDraftSchema.parse({ id: "fnd1", at: T, outcome: "fixed", note: "Kept from Friday." }));
    const { dialog } = open();
    await userEvent.click(await within(dialog).findByRole("button", { name: "Start over" }));
    expect(within(dialog).getByRole("textbox", { name: "Note" })).toHaveValue("");
    const undo = within(dialog).getByRole("button", { name: "Undo" });
    expect(undo).toHaveFocus();
    await userEvent.click(undo);
    expect(within(dialog).getByRole("textbox", { name: "Note" })).toHaveValue("Kept from Friday.");
  });

  it("shows the status each outcome leads to, and says when there is no new evidence", async () => {
    seed([builtinEvidence()]);
    const { dialog } = open();
    const option = await within(dialog).findByRole("radio", { name: /^Not fixed/ });
    expect(option).toHaveAccessibleName(/Mitigated → Reopened/);
    await userEvent.click(option);
    expect(within(dialog).getByText(/No new evidence/)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Record retest" })).toBeEnabled();
  });

  it("corrects the last recorded retest", async () => {
    seed([builtinEvidence()]);
    recordRetest({ findingId: "fnd1", outcome: "fixed", note: "Gone.", before: ["ev_http"], after: [], checks: [], scopeRevision: 3, at: T + 1000 });
    const { dialog } = open();
    await userEvent.click(within(dialog).getByRole("button", { name: "Correct" }));
    const correction = within(dialog).getByRole("group", { name: "Correct the last retest" });
    expect(within(correction).getByRole("radio", { name: /^Fixed/ })).toBeChecked();
    expect(within(correction).getByRole("radio", { name: /^Fixed/ })).toHaveFocus();
    await userEvent.click(within(correction).getByRole("radio", { name: /^Not fixed/ }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Save correction" }));
    expect(getDb().collection("retests").getAll()[0]).toMatchObject({ outcome: "not_fixed", note: "Gone." });
    expect(getDb().collection("findings").get("fnd1")?.status).toBe("reopened");
    expect(within(dialog).queryByRole("group", { name: "Correct the last retest" })).toBeNull();
    expect(within(dialog).getByRole("button", { name: "Correct" })).toHaveFocus();
  });

  it("offers the manual path for evidence that cannot run again", async () => {
    seed([{ id: "ev_note", title: "Header seen in Burp", content: "Strict-Transport-Security: max-age=86400", source: "manual" }], "confirmed");
    const { dialog } = open();
    expect(await within(dialog).findByText(/None of this finding's evidence records what produced it/)).toBeInTheDocument();
    const manual = within(dialog).getByTestId("retest-manual");
    expect(manual).toHaveTextContent("Header seen in Burp");
    expect(manual).toHaveTextContent("Nothing records what produced it.");
    expect(within(dialog).queryByRole("button", { name: "Run checks again" })).toBeNull();

    await userEvent.type(within(dialog).getByRole("textbox", { name: "New evidence" }), "Strict-Transport-Security: max-age=86400");
    await userEvent.click(within(dialog).getByRole("button", { name: "Attach as evidence" }));
    await within(dialog).findByText(/^Retest evidence · \d{4}-\d{2}-\d{2}$/);
    await userEvent.click(within(dialog).getByRole("radio", { name: /^Not fixed/ }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Record retest" }));

    const [retest] = getDb().collection("retests").getAll();
    expect(retest.before).toEqual(["ev_note"]);
    expect(retest.after).toHaveLength(1);
    expect(retest.checks).toEqual([]);
    const finding = getDb().collection("findings").get("fnd1")!;
    expect(finding.status).toBe("confirmed");
    expect(finding.history.at(-1)).toMatchObject({ from: "confirmed", to: "confirmed", note: "retest_not_fixed" });
  });

  it("drafts the note from before and after, and a flagged sentence must be resolved before it is used", async () => {
    seed([builtinEvidence()]);
    window.__QUTRA_COMPLETE_ONCE__ = (() =>
      JSON.stringify({
        sentences: [
          { text: "Before the fix, HSTS had max-age=86400.", cites: ["E1"] },
          { text: "After the fix, HSTS has max-age=31536000.", cites: ["E2"] },
          { text: "The server now runs nginx 1.25.3.", cites: ["E2"] },
        ],
      })) as CompleteOnceFixture;
    const { dialog } = open();
    const draft = await within(dialog).findByRole("button", { name: "Draft the note with Qutra" });
    // The evidence from before alone says nothing about the fix.
    expect(draft).toBeDisabled();
    await userEvent.click(within(dialog).getByRole("button", { name: "Run checks again" }));
    await within(dialog).findByTestId("retest-diff");
    await userEvent.type(within(dialog).getByRole("textbox", { name: "Note" }), "Checked with the client.");

    await userEvent.click(draft);
    const drafted = await within(dialog).findByTestId("retest-note-draft");
    expect(drafted).toHaveTextContent("1.25.3 does not appear in the evidence it cites.");
    const use = within(drafted).getByRole("button", { name: "Use as the note" });
    expect(use).toBeDisabled();

    await userEvent.click(within(drafted).getAllByRole("button", { name: "Remove this sentence" })[2]);
    await userEvent.click(use);
    expect(within(dialog).getByRole("textbox", { name: "Note" })).toHaveValue(
      "Checked with the client.\n\nBefore the fix, HSTS had max-age=86400. After the fix, HSTS has max-age=31536000.",
    );
  });

  it("does not give sensitive evidence to the model", async () => {
    seed([{ ...builtinEvidence(), sensitivity: "sensitive" }]);
    const { dialog } = open();
    await userEvent.click(await within(dialog).findByRole("button", { name: "Run checks again" }));
    await within(dialog).findByTestId("retest-diff");
    expect(within(dialog).getByRole("button", { name: "Draft the note with Qutra" })).toBeDisabled();
    expect(within(dialog).getByText(/Sensitive evidence is not given to the model/)).toBeInTheDocument();
  });
});
