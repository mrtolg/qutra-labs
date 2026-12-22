import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/* A collection takes writes of two kinds: `put`, `patch` and `remove` change
   the rows at once, while the durable ones wait for storage first. Two views
   can use both on one collection at the same time (a scope edit while a cloud
   allowance is saved), so neither may undo the other: not in memory, and not
   in the last batch storage was given. */

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

import { Database } from "./database";
import { SqliteAdapter } from "./sqliteAdapter";
import type { ToolInstallation } from "@/domain/lab";

type Write =
  | { kind: "replaceCollection"; collection: string; records: { id: string; data: string }[] }
  | { kind: "setKv"; key: string; value: string }
  | { kind: "remove"; key: string };

/** What storage holds once every batch sent so far has been applied. */
let disk: { collections: Map<string, unknown[]>; kv: Map<string, unknown> };

beforeEach(() => {
  disk = { collections: new Map(), kv: new Map() };
  invoke.mockImplementation(async (command: string, args: { writes: Write[] }) => {
    if (command === "storage_load") return { records: [], kv: [] };
    if (command !== "storage_apply_writes") return undefined;
    await new Promise((done) => setTimeout(done, 5));
    for (const write of args.writes) {
      if (write.kind === "replaceCollection") {
        disk.collections.set(
          write.collection,
          write.records.map((record) => JSON.parse(record.data) as unknown),
        );
      } else if (write.kind === "setKv") {
        disk.kv.set(write.key, JSON.parse(write.value));
      } else {
        disk.collections.delete(write.key);
        disk.kv.delete(write.key);
      }
    }
    return undefined;
  });
});

afterEach(() => {
  invoke.mockReset();
});

function installation(id: string, changes: Partial<ToolInstallation> = {}): ToolInstallation {
  return {
    id,
    displayName: id,
    runner: "executable",
    path: `C:\\tools\\${id}.exe`,
    sha256: "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
    sizeBytes: 1,
    version: "1",
    publisher: "",
    signatureState: "unsigned",
    category: "local",
    riskTier: "low",
    docUrl: "",
    iconEmoji: "",
    tags: [],
    workingDir: "C:\\tools",
    enabled: true,
    changedSinceVerify: false,
    demo: false,
    createdAt: 1,
    updatedAt: 1,
    ...changes,
  };
}

async function setup(...rows: ToolInstallation[]) {
  const storage = await SqliteAdapter.create();
  const db = new Database(storage);
  const col = db.collection("toolInstallations");
  if (rows.length > 0) col.bulkPut(rows);
  await storage.flush();
  return { db, col, storage };
}

const stored = () => disk.collections.get("toolInstallations") as ToolInstallation[];

describe("an immediate write while a durable one is being saved", () => {
  it("keeps both new records", async () => {
    const { col, storage } = await setup();
    const saving = col.putDurable(installation("durable"));
    await Promise.resolve();
    col.put(installation("immediate"));
    await saving;
    await storage.flush();

    expect(col.getAll().map((row) => row.id).sort()).toEqual(["durable", "immediate"]);
    expect(stored().map((row) => row.id).sort()).toEqual(["durable", "immediate"]);
  });

  it("keeps both changes to one record", async () => {
    const { col, storage } = await setup(installation("a"));
    const saving = col.patchDurable("a", { version: "2" });
    await Promise.resolve();
    col.patch("a", { displayName: "Renamed" });
    await saving;
    await storage.flush();

    expect(col.get("a")).toMatchObject({ version: "2", displayName: "Renamed" });
    expect(stored()).toEqual([expect.objectContaining({ version: "2", displayName: "Renamed" })]);
  });

  it("lets the later of two changes to one field stand", async () => {
    const { col, storage } = await setup(installation("a"));
    const saving = col.patchDurable("a", { displayName: "First" });
    await Promise.resolve();
    col.patch("a", { displayName: "Second" });
    await saving;
    await storage.flush();

    expect(col.get("a")?.displayName).toBe("Second");
    expect(stored()[0].displayName).toBe("Second");
  });

  it("does not bring back a record removed meanwhile", async () => {
    const { col, storage } = await setup(installation("a"), installation("b"));
    const saving = col.patchDurable("a", { version: "2" });
    await Promise.resolve();
    col.remove("b");
    await saving;
    await storage.flush();

    expect(col.getAll().map((row) => row.id)).toEqual(["a"]);
    expect(stored()).toEqual([expect.objectContaining({ id: "a", version: "2" })]);
  });

  it("removes a record durably without dropping one added meanwhile", async () => {
    const { col, storage } = await setup(installation("a"));
    const removing = col.removeDurable("a");
    await Promise.resolve();
    col.put(installation("b"));
    await removing;
    await storage.flush();

    expect(col.getAll().map((row) => row.id)).toEqual(["b"]);
    expect(stored().map((row) => row.id)).toEqual(["b"]);
  });

  it("keeps both preference changes", async () => {
    const { db, storage } = await setup();
    const saving = db.prefs.setDurable({ onboardingDone: true });
    await Promise.resolve();
    db.prefs.set({ locale: "tr" });
    await saving;
    await storage.flush();

    expect(db.prefs.get()).toMatchObject({ onboardingDone: true, locale: "tr" });
    expect(disk.kv.get("preferences")).toMatchObject({ onboardingDone: true, locale: "tr" });
  });
});

describe("deleting everything", () => {
  it("is done on disk before it resolves, as the page reloads right after", async () => {
    const { db, col, storage } = await setup(installation("a"));
    db.prefs.set({ onboardingDone: true });
    await storage.flush();

    await db.deleteEverything();

    expect([...disk.collections.keys()]).toEqual([]);
    expect([...disk.kv.keys()]).toEqual([]);
    expect(col.getAll()).toEqual([]);
    // Last, once nothing is left to remove: the text of the records too.
    expect(invoke.mock.lastCall).toEqual(["storage_erase_free_space", { db: "sqlite:contextos.db" }]);
  });
});
