import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { Database, setDbForTesting } from "@/lib/db/database";
import { MemoryStorageAdapter } from "@/lib/db/storage";
import { StorageSection } from "./StorageSection";
import { DB_PATH } from "./storagePaths";

vi.mock("@/lib/bridge", () => ({ isTauri: () => true }));

/* Storage and Privacy name the database folder; they read it from one place
   so the two screens cannot disagree. */
describe("Settings › Storage path", () => {
  it("shows the folder Rust really writes to", () => {
    setDbForTesting(new Database(new MemoryStorageAdapter()));
    render(<StorageSection />);
    expect(screen.getByText(DB_PATH)).toBeInTheDocument();
    expect(DB_PATH).toBe("%APPDATA%\\app.contextos.desktop\\contextos.db");
  });
});
