import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EvidenceSchema, FindingSchema } from "@/domain/findings";
import { Database, getDb, setDbForTesting } from "@/lib/db/database";
import { MemoryStorageAdapter } from "@/lib/db/storage";
import { correctRetest, keepRetestEvidence, recordRetest } from "./save";

const T = 1_700_000_000_000;

beforeEach(() => {
  setDbForTesting(new Database(new MemoryStorageAdapter()));
  getDb()
    .collection("findings")
    .put(
      FindingSchema.parse({
        id: "fnd_1",
        engagementId: "eng_1",
        title: "Short HSTS max-age",
        status: "mitigated",
        fingerprint: "manual:fnd_1",
        firstSeen: T,
        lastSeen: T,
        evidenceIds: ["ev_old"],
        createdAt: T,
        updatedAt: T,
      }),
    );
  getDb()
    .collection("evidence")
    .put(EvidenceSchema.parse({ id: "ev_old", engagementId: "eng_1", findingId: "fnd_1", title: "HTTP", capturedAt: T, createdAt: T }));
});

afterEach(() => setDbForTesting(null));

describe("keepRetestEvidence", () => {
  it("saves the evidence and adds it to the finding's evidence list", () => {
    const item = EvidenceSchema.parse({ id: "ev_new", engagementId: "eng_1", findingId: "fnd_1", title: "HTTP · 2026-12-01", capturedAt: T + 1, createdAt: T + 1 });
    keepRetestEvidence(item, T + 1);
    expect(getDb().collection("evidence").get("ev_new")).toMatchObject({ findingId: "fnd_1" });
    expect(getDb().collection("findings").get("fnd_1")?.evidenceIds).toEqual(["ev_old", "ev_new"]);
  });
});

describe("keepRetestEvidence with shared evidence", () => {
  it("adds to the retested finding only, and leaves every other link as it is", () => {
    const db = getDb();
    const other = { ...db.collection("findings").get("fnd_1")!, id: "fnd_2", fingerprint: "manual:fnd_2" };
    db.collection("findings").put(other);
    keepRetestEvidence(EvidenceSchema.parse({ id: "ev_new", engagementId: "eng_1", findingId: "fnd_2", title: "HTTP", capturedAt: T + 1, createdAt: T + 1 }), T + 1);
    expect(db.collection("findings").get("fnd_1")?.evidenceIds).toEqual(["ev_old"]);
    expect(db.collection("findings").get("fnd_2")).toMatchObject({ evidenceIds: ["ev_old", "ev_new"], updatedAt: T + 1 });
  });

  it("saves nothing for a finding that is gone", () => {
    const item = EvidenceSchema.parse({ id: "ev_new", engagementId: "eng_1", findingId: "gone", title: "HTTP", capturedAt: T, createdAt: T });
    expect(() => keepRetestEvidence(item, T)).toThrow("finding_not_found");
    expect(getDb().collection("evidence").get("ev_new")).toBeUndefined();
  });
});

describe("recordRetest", () => {
  it("keeps the record and moves the finding to the outcome's status, with a history entry", () => {
    const retest = recordRetest({
      findingId: "fnd_1",
      outcome: "not_fixed",
      note: "  Still max-age=86400.  ",
      before: ["ev_old"],
      after: ["ev_new"],
      checks: [{ tool: "http", target: "https://app.example.com/", state: "ok" }],
      scopeRevision: 3,
      at: T + 5,
    });
    expect(getDb().collection("retests").getAll()).toEqual([retest]);
    expect(retest).toMatchObject({ findingId: "fnd_1", engagementId: "eng_1", outcome: "not_fixed", note: "Still max-age=86400.", scopeRevision: 3 });
    const finding = getDb().collection("findings").get("fnd_1");
    expect(finding?.status).toBe("reopened");
    expect(finding?.history.at(-1)).toEqual({ at: T + 5, from: "mitigated", to: "reopened", note: "retest_not_fixed" });
  });

  it("can be corrected: the record says what it said before, and its date stays", () => {
    const entry = { findingId: "fnd_1", before: ["ev_old"], after: [], checks: [], scopeRevision: 3 };
    const { id } = recordRetest({ ...entry, outcome: "fixed", note: "Gone.", at: T + 5 });
    correctRetest(id, "not_fixed", " Still there on the API host. ", T + 9);
    expect(getDb().collection("retests").getAll()).toHaveLength(1);
    expect(getDb().collection("retests").get(id)).toMatchObject({
      at: T + 5,
      outcome: "not_fixed",
      note: "Still there on the API host.",
      corrections: [{ at: T + 9, outcome: "fixed", note: "Gone." }],
    });
    expect(getDb().collection("findings").get("fnd_1")?.status).toBe("reopened");

    // Only the wording: the finding has nothing new to say.
    const history = getDb().collection("findings").get("fnd_1")!.history;
    correctRetest(id, "not_fixed", "Still there.", T + 12);
    expect(getDb().collection("findings").get("fnd_1")!.history).toEqual(history);
  });

  it("refuses a finding that does not exist", () => {
    expect(() =>
      recordRetest({ findingId: "nope", outcome: "fixed", note: "", before: [], after: [], checks: [], scopeRevision: 0, at: T }),
    ).toThrow("finding_not_found");
    expect(getDb().collection("retests").getAll()).toEqual([]);
  });
});
