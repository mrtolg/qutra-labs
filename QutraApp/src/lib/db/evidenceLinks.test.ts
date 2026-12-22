import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EvidenceSchema, FindingSchema } from "@/domain/findings";
import { EngagementSchema } from "@/domain/lab";
import { evidenceNumbers } from "@/domain/lab/evidenceNumbers";
import { Database, getDb, setDbForTesting } from "./database";
import { deleteEvidence } from "./evidenceLinks";
import { MemoryStorageAdapter } from "./storage";

const T = 1_760_000_000_000;
let storage: MemoryStorageAdapter;

const evidence = (id: string) => EvidenceSchema.parse({ id, title: id, engagementId: "eng", capturedAt: T, createdAt: T });
const numbers = () =>
  Object.fromEntries(
    evidenceNumbers(getDb().collection("engagements").get("eng")!, getDb().collection("evidence").getAll()),
  );

beforeEach(() => {
  storage = new MemoryStorageAdapter();
  setDbForTesting(new Database(storage));
  getDb().collection("engagements").put(EngagementSchema.parse({ id: "eng", title: "Portal", createdAt: T, updatedAt: T }));
  getDb().collection("evidence").bulkPut([evidence("a"), evidence("b"), evidence("c")]);
});
afterEach(() => setDbForTesting(null));

describe("deleting evidence", () => {
  it("leaves every other number as it was, and gives the deleted one to nothing else, across a restart", () => {
    deleteEvidence("a", T);
    deleteEvidence("c", T);
    setDbForTesting(new Database(storage));
    getDb().collection("evidence").put(evidence("d"));
    expect(numbers()).toEqual({ b: 2, d: 4 });
  });

  it("takes it off the findings it supported, and a confirmed one left without any is new again", () => {
    getDb().collection("findings").put(
      FindingSchema.parse({
        id: "f", engagementId: "eng", title: "f", fingerprint: "f", status: "confirmed", evidenceIds: ["b"],
        firstSeen: T, lastSeen: T, createdAt: T, updatedAt: T,
      }),
    );
    deleteEvidence("b", T + 1);
    expect(getDb().collection("evidence").get("b")).toBeUndefined();
    expect(getDb().collection("findings").get("f")).toMatchObject({ status: "new", evidenceIds: [] });
  });

  it("deletes evidence that belongs to no investigation", () => {
    getDb().collection("evidence").put({ ...evidence("loose"), engagementId: undefined });
    deleteEvidence("loose", T);
    expect(getDb().collection("evidence").get("loose")).toBeUndefined();
  });
});
