import { describe, expect, it, vi } from "vitest";
import { EvidenceSchema, FindingSchema, type Finding } from "@/domain/findings";
import { EngagementSchema } from "@/domain/lab";
import { unionStoredLinks } from "@/domain/lab/evidenceLinks";
import type { CompleteOnceInput } from "@/lib/ai/completeOnce";
import { buildReportModel } from "./model";
import { DEFAULT_REPORT_OPTIONS } from "./select";
import { draftSummary, reviewSummary, summaryText } from "./summaryDraft";

const T = 1_764_000_000_000;

const finding = (id: string, overrides: Record<string, unknown>) =>
  FindingSchema.parse({
    id,
    engagementId: "eng-1",
    title: id,
    fingerprint: id,
    severity: "high",
    status: "confirmed",
    firstSeen: T,
    lastSeen: T,
    createdAt: T,
    updatedAt: T,
    ...overrides,
  });

const evidenceFor = (findings: Finding[]) =>
  findings.map((f) =>
    EvidenceSchema.parse({ id: `e-${f.id}`, findingId: f.id, engagementId: "eng-1", title: "x", capturedAt: T, createdAt: T }),
  );

const model = (findings = [
  finding("f-1", {
    title: "Admin panel without authentication",
    severity: "critical",
    description: "The panel at /admin answers without a session. [E1] Seen from C:\\Users\\bob\\notes.txt.",
    affectedTargets: ["portal.example.com"],
  }),
  finding("f-2", { title: "Expired TLS certificate", impact: "Browsers warn visitors.", cve: ["CVE-2024-0001"] }),
]) =>
  buildReportModel({
    engagement: EngagementSchema.parse({ id: "eng-1", title: "Portal", createdAt: T, updatedAt: T }),
    findings: unionStoredLinks(findings, evidenceFor(findings)),
    evidence: evidenceFor(findings),
    options: DEFAULT_REPORT_OPTIONS,
    locationHidden: "[hidden]",
    now: T,
  });

const answering = (...answers: string[]) => {
  const inputs: CompleteOnceInput[] = [];
  const complete = vi.fn(async (input: CompleteOnceInput) => {
    inputs.push(input);
    return { text: answers[inputs.length - 1] ?? "", model: "local-model", durationMs: 1 };
  });
  return { complete, inputs };
};

const sentence = (text: string, cites: string[]) => ({ text, cites });
const answer = (...sentences: { text: string; cites: string[] }[]) => JSON.stringify({ sentences });

describe("draftSummary", () => {
  it("sends the findings the report holds, as the report words them, and nothing masked", async () => {
    const { complete, inputs } = answering(answer(sentence("The admin panel is open to anyone.", ["F1"])));
    const draft = await draftSummary(model(), { complete, language: "English" });

    const { system, user } = inputs[0]!;
    expect(user).toContain("Admin panel without authentication");
    expect(user).toContain("Severity: critical");
    expect(user).toContain("Affected: portal.example.com");
    expect(user).toContain("Expired TLS certificate");
    expect(user).not.toContain("bob");
    expect(inputs[0]!.user).not.toContain("[E1]");
    // The findings are data: none of their text reaches the system message.
    expect(system).not.toContain("Admin panel");
    expect(draft.findings).toEqual([
      { label: "F1", id: "f-1" },
      { label: "F2", id: "f-2" },
    ]);
    expect(draft).toMatchObject({ model: "local-model", sentences: [{ text: "The admin panel is open to anyone.", cites: ["F1"] }] });
  });

  it("asks once more when the answer is not the schema's JSON, then gives up", async () => {
    const second = answering("not json", answer(sentence("One.", ["F1"])));
    expect((await draftSummary(model(), { ...second, language: "English" })).sentences).toHaveLength(1);
    expect(second.complete).toHaveBeenCalledTimes(2);

    const never = answering("not json", '{"sentences":[]}');
    await expect(draftSummary(model(), { ...never, language: "English" })).rejects.toMatchObject({ code: "invalid_json" });
  });

  it("does not ask without findings", async () => {
    const { complete } = answering();
    await expect(draftSummary(model([]), { complete, language: "English" })).rejects.toMatchObject({ code: "no_evidence" });
    expect(complete).not.toHaveBeenCalled();
  });

  it("drops labels the model repeated at the end of a sentence, and only those", async () => {
    const { complete } = answering(
      answer(sentence("The panel is open (F1).", ["F1"]), sentence("Traffic passes a load balancer (F5).", ["F2"])),
    );
    const { sentences } = await draftSummary(model(), { complete, language: "English" });
    expect(sentences.map((s) => s.text)).toEqual(["The panel is open.", "Traffic passes a load balancer (F5)."]);
  });
});

describe("reviewSummary", () => {
  it("holds each sentence to the findings it cites", async () => {
    const { complete } = answering(
      answer(
        sentence("The panel at /admin on portal.example.com is open.", ["F1"]),
        sentence("The certificate relates to CVE-2024-0001.", ["F2"]),
        sentence("The server runs nginx 1.18.0.", ["F1"]),
        sentence("Both need attention.", []),
        sentence("See CVE-2021-99999.", ["F9"]),
      ),
    );
    const draft = await draftSummary(model(), { complete, language: "English" });
    const { flags, blocking } = reviewSummary(draft, model());
    expect(flags.map((f) => [f.index, f.kind, f.detail])).toEqual([
      [2, "not_in_evidence", "1.18.0"],
      [3, "no_citation", undefined],
      [4, "unknown_label", "F9"],
      [4, "unknown_cve", "CVE-2021-99999"],
    ]);
    expect(blocking).toBe(3);
  });

  it("lets a sentence stand once the tester marked it as checked", async () => {
    const { complete } = answering(answer(sentence("Both need attention.", [])));
    const draft = await draftSummary(model(), { complete, language: "English" });
    expect(reviewSummary({ ...draft, sentences: [{ ...draft.sentences[0]!, checked: true }] }, model())).toEqual({
      flags: [],
      blocking: 0,
    });
  });

  it("asks nothing about a sentence the tester removed", async () => {
    const { complete } = answering(answer(sentence("Both need attention.", [])));
    const draft = await draftSummary(model(), { complete, language: "English" });
    const removed = { ...draft, sentences: [{ ...draft.sentences[0]!, removed: true }] };
    expect(reviewSummary(removed, model()).blocking).toBe(0);
  });

  it("no longer lets a sentence rest on a finding that left the report", async () => {
    const { complete } = answering(answer(sentence("The panel at /admin is open.", ["F1"])));
    const draft = await draftSummary(model(), { complete, language: "English" });
    expect(reviewSummary(draft, model()).blocking).toBe(0);
    const { flags } = reviewSummary(draft, model([finding("f-2", { title: "Expired TLS certificate" })]));
    expect(flags).toMatchObject([{ kind: "unknown_label", detail: "F1" }]);
  });
});

describe("summaryText", () => {
  it("joins the sentences and adds them after what the tester already wrote", () => {
    const kept = (text: string, removed = false) => ({ text, cites: ["F1"], checked: false, removed });
    const draft = { sentences: [kept(" One. "), kept("Gone.", true), kept("Two."), kept("  ")] };
    expect(summaryText("", draft)).toBe("One. Two.");
    expect(summaryText("Mine.\n", draft)).toBe("Mine.\n\nOne. Two.");
  });
});
