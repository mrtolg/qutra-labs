import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { EvidenceSchema, FindingSchema } from "@/domain/findings";
import { Database, getDb, setDbForTesting } from "@/lib/db/database";
import { MemoryStorageAdapter } from "@/lib/db/storage";
import { useDraftLaunch } from "@/features/drafting/launch";
import { LabEvidence } from "./labViews";
import { FindingInspector } from "./inspectors";
import type { Engagement } from "@/domain/lab";

/* Picking evidence for a finding draft, and how a drafted finding says
   where its text came from. */

const T = 1_700_000_000_000;
const engagement = { id: "eng", title: "Lab" } as Engagement;

beforeEach(() => {
  setDbForTesting(new Database(new MemoryStorageAdapter()));
  getDb().collection("evidence").bulkPut(
    ["a", "b", "c"].map((id) =>
      EvidenceSchema.parse({ id, title: `Output ${id}`, content: id, engagementId: "eng", capturedAt: T, createdAt: T }),
    ),
  );
});

afterEach(() => useDraftLaunch.getState().closeDraft());

describe("the Evidence view", () => {
  it("drafts a finding from the picked rows, in the table's order", async () => {
    render(
      <MemoryRouter>
        <LabEvidence engagement={engagement} targets={[]} />
      </MemoryRouter>,
    );
    const action = screen.getByRole("button", { name: /Draft a finding with Qutra/ });
    expect(action).toBeDisabled();

    await userEvent.click(screen.getByRole("checkbox", { name: "Select Output c" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Select Output a" }));
    // Picking a row does not open it.
    expect(document.querySelector(".lab-record")).toBeNull();
    await userEvent.click(action);
    expect(useDraftLaunch.getState().request).toEqual({ engagementId: "eng", evidenceIds: ["a", "c"] });

    await userEvent.click(screen.getByRole("checkbox", { name: "Select every evidence item" }));
    await userEvent.click(action);
    expect(useDraftLaunch.getState().request?.evidenceIds).toEqual(["a", "b", "c"]);
  });
});

describe("a drafted finding", () => {
  const finding = (provenance?: object) =>
    FindingSchema.parse({
      id: "f",
      engagementId: "eng",
      title: "Path traversal",
      fingerprint: "f",
      firstSeen: T,
      lastSeen: T,
      createdAt: T,
      updatedAt: T,
      provenance,
    });

  it("says a local model wrote it and the tester reviewed it", () => {
    getDb()
      .collection("findings")
      .put(finding({ kind: "model_draft", model: "qwen2.5-7b", draftedAt: T, flagsResolved: 1, edited: true }));
    render(
      <MemoryRouter>
        <FindingInspector id="f" />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("finding-provenance")).toHaveTextContent(
      "Drafted by a local model (qwen2.5-7b), reviewed by you",
    );
  });

  it("says nothing of the kind for a finding written by hand", () => {
    getDb().collection("findings").put(finding());
    render(
      <MemoryRouter>
        <FindingInspector id="f" />
      </MemoryRouter>,
    );
    expect(screen.queryByTestId("finding-provenance")).toBeNull();
  });
});
