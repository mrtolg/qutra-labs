import { describe, expect, it, vi } from "vitest";
import { EvidenceSchema, type Evidence } from "@/domain/findings";
import { CompleteOnceError, type CompleteOnce, type CompleteOnceInput } from "@/lib/ai/completeOnce";
import type { CweEntry } from "./cwe";
import { draftFinding, DraftingError, type DraftFindingContext } from "./draftFinding";
import type { ModelDraft } from "./schema";

const T = 1_700_000_000_000;

const evidence: Evidence[] = [
  EvidenceSchema.parse({
    id: "ev-1",
    title: "curl -I http://10.0.5.12:8080/cgi-bin/",
    content: "HTTP/1.1 200 OK\nServer: Apache/2.4.49 (Unix)\nGET /cgi-bin/.%2e/.%2e/etc/passwd -> root:x:0:0",
    capturedAt: T,
    createdAt: T,
  }),
  EvidenceSchema.parse({
    id: "ev-secret",
    title: "session cookie",
    content: "PHPSESSID=abc",
    sensitivity: "sensitive",
    capturedAt: T,
    createdAt: T,
  }),
];

const catalog: CweEntry[] = [
  { id: "CWE-22", name: "Path Traversal", description: "Pathname outside a restricted directory via /etc/passwd." },
  { id: "CWE-79", name: "Cross-site Scripting", description: "Script in a victim's browser." },
];

const answer: ModelDraft = {
  title: "Path traversal in Apache 2.4.49",
  severity: "critical",
  severityReason: { text: "/etc/passwd was read without authentication.", cites: ["E1"] },
  description: [{ text: "Apache 2.4.49 returned /etc/passwd for a /cgi-bin/ request.", cites: ["E1"] }],
  impact: [{ text: "Any readable file on the host can be retrieved.", cites: ["E1"] }],
  remediation: [{ text: "Upgrade Apache httpd.", cites: [] }],
  affected: ["10.0.5.12:8080"],
  cwe: ["CWE-22"],
};

function context(complete: CompleteOnce, over: Partial<DraftFindingContext> = {}): DraftFindingContext {
  let clock = T;
  return {
    complete,
    language: "English",
    targets: ["10.0.5.12"],
    knownCves: new Set(),
    catalog,
    now: () => (clock += 1_000),
    ...over,
  };
}

const replies = (...texts: string[]) => {
  const queue = [...texts];
  return vi.fn<CompleteOnce>(async () => ({ text: queue.shift() ?? "", model: "qwen2.5:14b", durationMs: 900 }));
};

describe("draftFinding", () => {
  it("packs, prompts, completes and reviews in one call", async () => {
    const complete = replies(JSON.stringify(answer));
    const result = await draftFinding(evidence, context(complete));

    expect(result.pack.entries.map((e) => e.evidenceId)).toEqual(["ev-1"]);
    expect(result.pack.omitted).toBe(1);
    expect(result.candidates.map((c) => c.id)).toEqual(["CWE-22"]);
    expect(result.reviewed.blocking).toBe(0);
    expect(result.reviewed.draft).toEqual(answer);
    expect(result).toMatchObject({ model: "qwen2.5:14b", durationMs: 900, attempts: 1, draftedAt: T + 1_000 });

    const sent = complete.mock.calls[0][0] as CompleteOnceInput;
    expect(sent.user).toContain("Apache/2.4.49");
    expect(sent.user).not.toContain("PHPSESSID");
    expect(JSON.stringify(sent.schema)).toContain("CWE-22");
  });

  it("gives the panel what it needs to review an edited draft again", async () => {
    const result = await draftFinding(evidence, context(replies(JSON.stringify(answer))));
    expect([...result.reviewContext.allowedCwe]).toEqual(["CWE-22"]);
    expect(result.reviewContext.targets).toEqual(["10.0.5.12"]);
  });

  it("asks once more when the answer is not a draft, then gives up", async () => {
    const retried = replies("{\"title\": ", JSON.stringify(answer));
    const result = await draftFinding(evidence, context(retried));
    expect(result.attempts).toBe(2);
    expect(result.durationMs).toBe(1_800);
    expect((retried.mock.calls[1][0] as CompleteOnceInput).user).toMatch(/not valid JSON/);

    const hopeless = replies("nope", "{\"title\":\"x\"}");
    await expect(draftFinding(evidence, context(hopeless))).rejects.toMatchObject({ code: "invalid_json" });
    expect(hopeless).toHaveBeenCalledTimes(2);
  });

  it("does not call the model without evidence to send", async () => {
    const complete = replies(JSON.stringify(answer));
    await expect(draftFinding([evidence[1]], context(complete))).rejects.toBeInstanceOf(DraftingError);
    await expect(draftFinding([], context(complete))).rejects.toMatchObject({ code: "no_evidence" });
    expect(complete).not.toHaveBeenCalled();
  });

  it("includes sensitive evidence only when asked", async () => {
    const complete = replies(JSON.stringify(answer));
    const result = await draftFinding(evidence, context(complete, { includeSensitive: true }));
    expect(result.pack.entries).toHaveLength(2);
  });

  it("passes completion errors through and does not retry them", async () => {
    const complete = vi.fn<CompleteOnce>(async () => {
      throw new CompleteOnceError("context_exceeded");
    });
    await expect(draftFinding(evidence, context(complete))).rejects.toMatchObject({ code: "context_exceeded" });
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it("hands the signal and progress to the completion", async () => {
    const complete = replies(JSON.stringify(answer));
    const controller = new AbortController();
    const onProgress = vi.fn();
    await draftFinding(evidence, context(complete, { onProgress }), controller.signal);
    const sent = complete.mock.calls[0][0] as CompleteOnceInput;
    expect(sent.signal).toBe(controller.signal);
    expect(sent.onProgress).toBe(onProgress);
  });

  it("offers no CWE when there is no catalog", async () => {
    const complete = replies(JSON.stringify({ ...answer, cwe: [] }));
    const result = await draftFinding(evidence, context(complete, { catalog: [] }));
    expect(result.candidates).toEqual([]);
    expect((complete.mock.calls[0][0] as CompleteOnceInput).user).toMatch(/no CWE candidates/);
  });
});
