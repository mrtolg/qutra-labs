import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const files = vi.hoisted(() => ({
  write: vi.fn<(id: string, name: string, contents: string) => Promise<string>>(),
  writeDocument: vi.fn<(id: string, name: string, bytes: Uint8Array) => Promise<string>>(),
  folder: true,
}));
vi.mock("@/lib/engagementFolders", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/engagementFolders")>()),
  engagementFolders: {
    available: () => files.folder,
    get: async () => ({ path: "C:\\Investigations\\Home Lab" }),
    write: files.write,
    writeDocument: files.writeDocument,
  },
}));
vi.mock("@/lib/time", () => ({ now: () => 1_760_000_000_000 }));

import { EvidenceSchema, FindingSchema } from "@/domain/findings";
import { EngagementSchema } from "@/domain/lab";
import { Database, getDb, setDbForTesting } from "@/lib/db/database";
import { MemoryStorageAdapter } from "@/lib/db/storage";
import { readZip } from "@/test/readZip";
import { sha256HexBytes } from "@/lib/hash";
import { deleteEvidence } from "@/lib/db/evidenceLinks";
import { keepRetestEvidence, recordRetest } from "@/features/retest/save";
import { exportEngagementReport, type ReportRequest } from "./exportReport";
import { reportWords } from "./reportBuild";

const T = 1_760_000_000_000;
const engagement = EngagementSchema.parse({
  id: "eng-1",
  title: "Home Lab",
  purpose: "training_lab",
  status: "active",
  scopeId: "sc-1",
  createdAt: T,
  updatedAt: T,
});
const words = reportWords((key) => key);
const request = (format: ReportRequest["format"]): ReportRequest => ({ format, words, fileWord: "Report", language: "en" });

beforeEach(() => {
  setDbForTesting(new Database(new MemoryStorageAdapter()));
  getDb()
    .collection("findings")
    .put(
      FindingSchema.parse({
        id: "f-1",
        engagementId: "eng-1",
        title: "Open SSH",
        severity: "high",
        status: "confirmed",
        fingerprint: "fp-1",
        evidenceIds: ["ev-1"],
        firstSeen: T,
        lastSeen: T,
        createdAt: T,
        updatedAt: T,
      }),
    );
  getDb()
    .collection("evidence")
    .put(
      EvidenceSchema.parse({
        id: "ev-1",
        findingId: "f-1",
        engagementId: "eng-1",
        title: "nmap",
        content: "22/tcp open ssh",
        capturedAt: T,
        createdAt: T,
      }),
    );
});

afterEach(() => {
  files.write.mockReset();
  files.writeDocument.mockReset();
  files.folder = true;
  vi.restoreAllMocks();
  setDbForTesting(null);
});

describe("exporting the report", () => {
  it("keeps a record of the report once its file is saved", async () => {
    files.write.mockResolvedValue("ok");

    const saved = await exportEngagementReport(engagement, request("markdown"));

    expect(saved.folder).toBe(true);
    const [record] = getDb().collection("reports").getAll();
    expect(record).toMatchObject({ engagementId: "eng-1", includedFindingIds: ["f-1"] });
  });

  it("leaves no record behind when the file cannot be written", async () => {
    files.write.mockRejectedValue(new Error("disk full"));

    await expect(exportEngagementReport(engagement, request("markdown"))).rejects.toThrow("disk full");

    expect(getDb().collection("reports").getAll()).toEqual([]);
  });

  it("writes the Word document's bytes into the folder and records their hash", async () => {
    files.writeDocument.mockResolvedValue("ok");

    const saved = await exportEngagementReport(engagement, request("docx"));

    expect(files.write).not.toHaveBeenCalled();
    const [id, name, bytes] = files.writeDocument.mock.calls[0]!;
    expect([id, name]).toEqual(["eng-1", saved.fileName]);
    expect(name).toMatch(/^Report \d{4}-\d{2}-\d{2} \d{4}\.docx$/);
    expect(readZip(bytes).map((entry) => entry.name)).toContain("word/document.xml");
    const [record] = getDb().collection("reports").getAll();
    expect(record).toMatchObject({ format: "docx", body: "", includedFindingIds: ["f-1"], sha256: await sha256HexBytes(bytes) });
  });

  it("leaves no record of a Word document that could not be written", async () => {
    files.writeDocument.mockRejectedValue("file_too_large");
    await expect(exportEngagementReport(engagement, request("docx"))).rejects.toBe("file_too_large");
    expect(getDb().collection("reports").getAll()).toEqual([]);
  });

  it("downloads the document in the browser build", async () => {
    files.folder = false;
    const blobs: Blob[] = [];
    URL.createObjectURL = vi.fn((blob: Blob) => {
      blobs.push(blob);
      return "blob:report";
    });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    const saved = await exportEngagementReport(engagement, request("docx"));

    expect(saved).toMatchObject({ folder: false, fileName: "qutra-report-home-lab-2025-10-09.docx" });
    expect(blobs[0]!.type).toBe("application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    expect(getDb().collection("reports").getAll()).toHaveLength(1);
  });

  it("uses the summary and author saved with the investigation in both files", async () => {
    files.write.mockResolvedValue("ok");
    files.writeDocument.mockResolvedValue("ok");
    getDb().collection("engagements").put({
      ...engagement,
      clientReport: { summary: "One host needs attention.", preparedBy: "A. Tester", updatedAt: T },
    });

    await exportEngagementReport(engagement, request("markdown"));
    await exportEngagementReport(engagement, request("docx"));

    const markdown = files.write.mock.calls[0]![2];
    const document = readZip(files.writeDocument.mock.calls[0]![2]).find((entry) => entry.name === "word/document.xml")!;
    const xml = new TextDecoder().decode(document.data);
    for (const file of [markdown, xml]) {
      expect(file).toContain("One host needs attention.");
      expect(file).toContain("A. Tester");
    }
    const summaries = getDb().collection("reports").getAll().map((r) => r.executiveSummary);
    expect(summaries).toEqual(["One host needs attention.", "One host needs attention."]);
  });

  it("carries a recorded retest in both files, its evidence under the numbers of the investigation", async () => {
    files.write.mockResolvedValue("ok");
    files.writeDocument.mockResolvedValue("ok");
    const db = getDb();
    db.collection("engagements").put(engagement);
    const extra = (id: string, title: string, sha256: string) =>
      EvidenceSchema.parse({ id, engagementId: "eng-1", findingId: "f-1", title, sha256, capturedAt: T, createdAt: T });
    db.collection("evidence").put({ ...extra("ev-loose", "Unrelated", ""), findingId: undefined });
    keepRetestEvidence(extra("ev-after", "nmap again", "ab".repeat(32)), T);
    const entry = { findingId: "f-1", before: ["ev-1"], after: ["ev-after"], checks: [], scopeRevision: 0 };
    recordRetest({ ...entry, outcome: "not_fixed", note: "Still open.", at: T - 1 });
    recordRetest({ ...entry, outcome: "fixed", note: "Port 22 is closed.", at: T });
    db.collection("findings").patch("f-1", { description: "It answers. [E1] It was E2 once. [E2, E3]" });
    deleteEvidence("ev-loose", T);

    await exportEngagementReport(engagement, request("markdown"));
    await exportEngagementReport(engagement, request("docx"));

    const markdown = files.write.mock.calls[0]![2];
    const part = readZip(files.writeDocument.mock.calls[0]![2]).find((item) => item.name === "word/document.xml")!;
    const xml = new TextDecoder().decode(part.data);
    const text = xml.replace(/<\/w:p>/g, "\n").replace(/<[^>]+>/g, "");
    expect(markdown).toContain("## lab.report.w.retests\n\n### Open SSH\n\n- **lab.report.w.outcome:** lab.report.w.outcome.fixed");
    expect(markdown).toContain("- **lab.report.w.before:** E1 · nmap · ");
    expect(markdown).toContain(`- **lab.report.w.after:** E3 · nmap again · SHA-256 ${"ab".repeat(32)}`);
    expect(markdown).toContain("### E3 · nmap again");
    expect(text).toContain(`E3 · nmap again · SHA-256 ${"ab".repeat(32)}`);
    expect(xml).toContain('w:anchor="evidence_E3"');
    expect(xml).not.toContain('w:anchor="evidence_E2"');
    for (const file of [markdown, text]) {
      // E2 was deleted: E3 is still E3, and the gap is explained.
      expect(file).toContain("It answers. [E1] It was E2 once. [E2, E3]");
      expect(file).toContain("lab.report.w.numberGaps");
      expect(file).toContain("Port 22 is closed.");
      expect(file).not.toContain("Still open.");
    }
  });
});
