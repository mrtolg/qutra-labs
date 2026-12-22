import { describe, expect, it, vi } from "vitest";
import { EvidenceSchema } from "@/domain/findings";
import { DraftingError } from "@/domain/drafting";
import type { CompleteOnce } from "@/lib/ai/completeOnce";
import { buildNotePrompt, draftRetestNote, noteText, notePack, parseNote } from "./note";

const T = 1_700_000_000_000;
const ev = (id: string, title: string, content: string) => EvidenceSchema.parse({ id, title, content, capturedAt: T, createdAt: T });

const before = ev("ev_before", "HTTP · https://app.example.com/", "[warn] hsts = max-age=86400");
const after = ev("ev_after", "HTTP · https://app.example.com/ · 2026-12-01", "[pass] hsts = max-age=31536000");

const numbers = new Map([["ev_before", 2], ["ev_after", 5]]);

const answer = (sentences: unknown) => JSON.stringify({ sentences });
const completing = (...texts: string[]): CompleteOnce => {
  const queue = [...texts];
  return vi.fn(async () => ({ text: queue.shift() ?? "", model: "fixture", durationMs: 1 }));
};

describe("notePack and buildNotePrompt", () => {
  it("labels each entry with its number in the investigation, and says which side each entry is", () => {
    const pack = notePack([before], [after], numbers);
    expect(pack.entries.map((e) => [e.label, e.evidenceId, e.title])).toEqual([
      ["E2", "ev_before", "Before the fix: HTTP · https://app.example.com/"],
      ["E5", "ev_after", "After the fix: HTTP · https://app.example.com/ · 2026-12-01"],
    ]);
  });

  it("fences the evidence and passes the tester's outcome, not a verdict to reach", () => {
    const prompt = buildNotePrompt(notePack([before], [after], numbers), { language: "English", outcome: "fixed", fence: "f00" });
    expect(prompt.user).toContain("<<<E2 f00>>>");
    expect(prompt.user).toContain("<<<END E5 f00>>>");
    expect(prompt.user).toContain("The tester recorded the outcome: fixed.");
    expect(prompt.system).not.toContain("max-age");
  });
});

describe("parseNote", () => {
  it("takes two to four cited sentences and nothing else", () => {
    const two = [
      { text: "a", cites: ["E1"] },
      { text: "b", cites: ["E2"] },
    ];
    expect(parseNote(answer(two))).toEqual(two);
    expect(parseNote(answer(two.slice(0, 1)))).toBeNull();
    expect(parseNote(answer([...two, ...two, ...two]))).toBeNull();
    expect(parseNote("not json")).toBeNull();
  });
});

describe("draftRetestNote", () => {
  const ctx = { language: "English", targets: ["app.example.com"], numbers };

  it("reviews every sentence against the entries it cites", async () => {
    const complete = completing(
      answer([
        { text: "Before the fix, HSTS had a max-age of 86400.", cites: ["E2"] },
        { text: "After the fix, the max-age is 31536000.", cites: ["E5"] },
        { text: "The server now sends nginx/1.25.3.", cites: ["E5"] },
      ]),
    );
    const note = await draftRetestNote([before], [after], { ...ctx, complete });
    expect(note.model).toBe("fixture");
    expect(note.flags).toEqual([{ field: "note", index: 2, kind: "not_in_evidence", detail: "1.25.3" }]);
  });

  it("asks once more when the first answer is not a note, then gives up", async () => {
    const good = answer([
      { text: "Before, max-age was 86400.", cites: ["E2"] },
      { text: "After, it is 31536000.", cites: ["E5"] },
    ]);
    const retried = completing("{", good);
    await expect(draftRetestNote([before], [after], { ...ctx, complete: retried })).resolves.toMatchObject({ flags: [] });
    expect(retried).toHaveBeenCalledTimes(2);

    await expect(draftRetestNote([before], [after], { ...ctx, complete: completing("{", "{") })).rejects.toEqual(new DraftingError("invalid_json"));
  });

  it("does not ask the model without evidence", async () => {
    const complete = completing();
    await expect(draftRetestNote([], [], { ...ctx, complete })).rejects.toEqual(new DraftingError("no_evidence"));
    expect(complete).not.toHaveBeenCalled();
  });

  it("joins the sentences into the note's text", () => {
    expect(noteText([{ text: " One. ", cites: [] }, { text: "", cites: [] }, { text: "Two.", cites: [] }])).toBe("One. Two.");
  });
});
