import { afterEach, beforeEach, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Database, getDb, setDbForTesting } from "@/lib/db/database";
import { MemoryStorageAdapter } from "@/lib/db/storage";
import { createEngagement } from "@/services/appService";
import { AdvancedSection } from "./AdvancedSection";

beforeEach(() => setDbForTesting(new Database(new MemoryStorageAdapter())));
afterEach(() => setDbForTesting(null));

it("says what deleting all data takes, with counts, and what it leaves on the computer", async () => {
  createEngagement("First");
  createEngagement("Second");
  render(<AdvancedSection />);
  await userEvent.click(screen.getByRole("button", { name: "Delete" }));

  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveTextContent("2 investigations, 0 targets, 0 findings, 0 pieces of evidence");
  expect(dialog).toHaveTextContent(/stays on this computer: the investigation folders with exported reports/);
  expect(dialog).toHaveTextContent(/saved API keys/);
  expect(dialog).toHaveTextContent(/local models/);

  const confirm = screen.getAllByRole("button", { name: "Delete" }).at(-1)!;
  expect(confirm).toBeDisabled();
  await userEvent.type(screen.getByLabelText("DELETE"), "delete");
  expect(confirm).toBeDisabled();
  expect(getDb().collection("engagements").getAll()).toHaveLength(2);
});
