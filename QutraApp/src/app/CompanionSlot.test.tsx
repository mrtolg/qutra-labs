import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { Database, getDb, setDbForTesting } from "@/lib/db/database";
import { MemoryStorageAdapter } from "@/lib/db/storage";
import { CompanionSlot } from "./CompanionSlot";

// The bubble itself is covered by its own tests; here only whether the slot
// brings it in, so the lazy chunk is a stub that resolves at once.
vi.mock("@/features/companion/Companion", () => ({
  default: () => <div data-testid="companion-bubble" />,
}));

beforeEach(() => setDbForTesting(new Database(new MemoryStorageAdapter())));

function renderSlot() {
  return render(
    <MemoryRouter initialEntries={["/overview"]}>
      <CompanionSlot />
    </MemoryRouter>,
  );
}

describe("the companion slot", () => {
  it("draws nothing while the companion is off, which is how it starts", () => {
    renderSlot();
    expect(getDb().prefs.get().companionEnabled).toBe(false);
    expect(screen.queryByTestId("companion")).not.toBeInTheDocument();
  });

  it("brings the bubble in once it is turned on, and takes it away when off", async () => {
    renderSlot();
    act(() => getDb().prefs.set({ companionEnabled: true }));
    expect(await screen.findByTestId("companion-bubble")).toBeInTheDocument();

    act(() => getDb().prefs.set({ companionEnabled: false }));
    expect(screen.queryByTestId("companion-bubble")).not.toBeInTheDocument();
  });
});
