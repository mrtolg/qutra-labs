import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { RetestSchema } from "@/domain/findings";
import { EngagementSchema } from "@/domain/lab";
import { Database, getDb, setDbForTesting } from "@/lib/db/database";
import { MemoryStorageAdapter } from "@/lib/db/storage";
import { engagementFolders } from "@/lib/engagementFolders";
import { ENGAGEMENT_RECORD_FILE, useEngagementAutosave } from "./useEngagementAutosave";

beforeEach(() => {
  setDbForTesting(new Database(new MemoryStorageAdapter()));
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  setDbForTesting(null);
});

it("keeps the investigation's retests, and no other's, in its folder", async () => {
  vi.spyOn(engagementFolders, "available").mockReturnValue(true);
  const write = vi.spyOn(engagementFolders, "write").mockResolvedValue("");
  const retest = (id: string, engagementId: string) =>
    RetestSchema.parse({ id, findingId: "f1", engagementId, at: 1, outcome: "fixed", createdAt: 1 });
  getDb().collection("retests").bulkPut([retest("rt1", "eng1"), retest("rt2", "eng2")]);
  const engagement = EngagementSchema.parse({ id: "eng1", title: "Example", folderPath: "C:\\x", createdAt: 1, updatedAt: 1 });

  renderHook(() => useEngagementAutosave(engagement));
  await act(() => vi.advanceTimersByTimeAsync(2000));

  const [id, file, contents] = write.mock.calls[0]!;
  expect([id, file]).toEqual(["eng1", ENGAGEMENT_RECORD_FILE]);
  expect(JSON.parse(contents).retests.map((row: { id: string }) => row.id)).toEqual(["rt1"]);
});
