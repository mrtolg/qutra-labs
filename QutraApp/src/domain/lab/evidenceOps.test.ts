import { describe, it, expect } from "vitest";
import {
  evidenceFromRunOutput,
  evidenceFromArtifact,
  evidenceFromText,
  EVIDENCE_TEXT_LIMIT,
} from "./evidenceOps";
import { sha256Hex } from "@/lib/hash";

const T = 1_700_000_000_000;

describe("evidenceFromRunOutput", () => {
  it("builds a text evidence record linked to run + finding", async () => {
    const ev = await evidenceFromRunOutput({
      runId: "run-1",
      engagementId: "eng-1",
      findingId: "f-1",
      content: "open port 80/tcp",
      stream: "stdout",
      commandPreview: "nmap -sV 127.0.0.1",
      now: T,
    });
    expect(ev.kind).toBe("output");
    expect(ev.findingId).toBe("f-1");
    expect(ev.engagementId).toBe("eng-1");
    expect(ev.runId).toBe("run-1");
    expect(ev.content).toContain("open port 80/tcp");
    expect(ev.source).toBe("run:run-1 (stdout)");
    expect(ev.title).toBe("nmap -sV 127.0.0.1");
    expect(ev.sha256).toBe(await sha256Hex(ev.content));
  });

  it("truncates very large output and marks it", async () => {
    const big = "x".repeat(EVIDENCE_TEXT_LIMIT + 500);
    const ev = await evidenceFromRunOutput({
      runId: "run-2",
      content: big,
      now: T,
    });
    expect(ev.content.length).toBeLessThanOrEqual(EVIDENCE_TEXT_LIMIT + 20);
    expect(ev.content).toContain("[truncated]");
    expect(ev.sha256).toHaveLength(64);
  });
});

describe("evidenceFromRunOutput with only the end of the output", () => {
  it("keeps the end and marks the missing beginning", async () => {
    const ev = await evidenceFromRunOutput({
      runId: "run-3",
      content: `${"x".repeat(EVIDENCE_TEXT_LIMIT)}\nNmap done`,
      tailOnly: true,
      now: T,
    });
    expect(ev.content.startsWith("[truncated]…\n")).toBe(true);
    expect(ev.content.endsWith("Nmap done")).toBe(true);
    expect(ev.content.length).toBeLessThanOrEqual(EVIDENCE_TEXT_LIMIT + 20);
  });
});

describe("evidenceFromText", () => {
  it("says so when the text was too long to keep whole", async () => {
    const ev = await evidenceFromText({ content: "x".repeat(EVIDENCE_TEXT_LIMIT + 1), now: T });
    expect(ev.content.endsWith("\n…[truncated]")).toBe(true);
    expect(ev.sha256).toBe(await sha256Hex(ev.content));
  });

  it("does not invent a run relationship for manual evidence", async () => {
    const ev = await evidenceFromText({
      engagementId: "eng-1",
      findingId: "f-1",
      content: "Observed manually",
      now: T,
    });
    expect(ev.kind).toBe("text");
    expect(ev.source).toBe("manual");
    expect(ev.runId).toBeUndefined();
    expect(ev.sha256).toBe(await sha256Hex("Observed manually"));
  });
});

describe("evidenceFromArtifact", () => {
  it("references a path and never inlines content", () => {
    const ev = evidenceFromArtifact({
      runId: "run-3",
      path: "C:/data/lab/runs/run-3/stdout.log",
      kind: "stdout",
      sizeBytes: 2048,
      sha256: "abc",
      now: T,
    });
    expect(ev.content).toBe("");
    expect(ev.path).toContain("stdout.log");
    expect(ev.sha256).toBe("abc");
  });
});
