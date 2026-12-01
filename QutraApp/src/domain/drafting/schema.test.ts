import { describe, expect, it } from "vitest";
import {
  draftJsonSchema,
  MAX_DESCRIPTION_SENTENCES,
  MAX_IMPACT_SENTENCES,
  MAX_REMEDIATION_SENTENCES,
  MAX_TITLE_CHARS,
  ModelDraftSchema,
  parseModelDraft,
  type ModelDraft,
} from "./schema";

const valid: ModelDraft = {
  title: "Outdated Apache httpd with a known path traversal",
  severity: "high",
  severityReason: { text: "The banner shows Apache 2.4.49.", cites: ["E1"] },
  description: [{ text: "Port 8080 serves Apache 2.4.49.", cites: ["E1"] }],
  impact: [],
  remediation: [{ text: "Upgrade Apache httpd.", cites: [] }],
  affected: ["10.0.5.12:8080"],
  cwe: [],
};

describe("ModelDraftSchema", () => {
  it("accepts a well-formed draft", () => {
    expect(ModelDraftSchema.parse(valid)).toEqual(valid);
  });

  it.each([
    ["a title over the limit", { title: "x".repeat(MAX_TITLE_CHARS + 1) }],
    ["an unknown severity", { severity: "severe" }],
    ["no description sentence", { description: [] }],
    ["no remediation sentence", { remediation: [] }],
    ["a label that is not E<n>", { description: [{ text: "Open.", cites: ["evidence 1"] }] }],
    ["a CWE not in CWE-<n> form", { cwe: ["79"] }],
    ["an empty sentence", { impact: [{ text: "", cites: ["E1"] }] }],
  ])("refuses %s", (_name, change) => {
    expect(ModelDraftSchema.safeParse({ ...valid, ...change }).success).toBe(false);
  });
});

describe("parseModelDraft", () => {
  it("parses a JSON answer", () => {
    expect(parseModelDraft(JSON.stringify(valid))).toEqual({ ok: true, draft: valid });
  });

  it("drops a trailing label list the model also wrote into a sentence", () => {
    const answer = {
      ...valid,
      severityReason: { text: "The banner shows Apache 2.4.49 (E1).", cites: ["E1"] },
      description: [
        { text: "Port 8080 serves Apache 2.4.49 (E1, E3)", cites: ["E1", "E3"] },
        { text: "The traversal returned /etc/passwd. (E2)", cites: ["E2"] },
        { text: "Version 2.4.49 (Unix) is in the banner.", cites: ["E1"] },
      ],
    };
    const parsed = parseModelDraft(JSON.stringify(answer));
    expect(parsed.ok && parsed.draft.severityReason.text).toBe("The banner shows Apache 2.4.49.");
    expect(parsed.ok && parsed.draft.description.map((s) => s.text)).toEqual([
      "Port 8080 serves Apache 2.4.49",
      "The traversal returned /etc/passwd.",
      "Version 2.4.49 (Unix) is in the banner.",
    ]);
  });

  it("says why an answer is not a draft", () => {
    expect(parseModelDraft("{\"title\": ")).toEqual({ ok: false, reason: "not_json" });
    expect(parseModelDraft("{\"title\": \"x\"}")).toEqual({ ok: false, reason: "wrong_shape" });
  });
});

describe("draftJsonSchema", () => {
  it("names the same fields as the zod schema and closes the object", () => {
    const schema = draftJsonSchema([]) as {
      required: string[];
      properties: Record<string, unknown>;
      additionalProperties: boolean;
    };
    const fields = Object.keys(ModelDraftSchema.shape).sort();
    expect(Object.keys(schema.properties).sort()).toEqual(fields);
    expect([...schema.required].sort()).toEqual(fields);
    expect(schema.additionalProperties).toBe(false);
  });

  it("carries the same limits as the zod schema", () => {
    const { properties } = draftJsonSchema([]) as { properties: Record<string, Record<string, unknown>> };
    expect(properties.title.maxLength).toBe(MAX_TITLE_CHARS);
    expect(properties.severity.enum).toEqual(["info", "low", "medium", "high", "critical"]);
    expect(properties.description).toMatchObject({ minItems: 1, maxItems: MAX_DESCRIPTION_SENTENCES });
    expect(properties.impact).toMatchObject({ minItems: 0, maxItems: MAX_IMPACT_SENTENCES });
    expect(properties.remediation).toMatchObject({ minItems: 1, maxItems: MAX_REMEDIATION_SENTENCES });
  });

  it("offers only the candidate CWE ids, and none when there are no candidates", () => {
    const { properties } = draftJsonSchema(["CWE-22", "CWE-79"]) as {
      properties: { cwe: { items: { enum?: string[] }; maxItems: number } };
    };
    expect(properties.cwe.items.enum).toEqual(["CWE-22", "CWE-79"]);
    const none = draftJsonSchema([]) as { properties: { cwe: { maxItems: number } } };
    expect(none.properties.cwe.maxItems).toBe(0);
  });

  it("stays well under the engine's 16 KiB schema limit", () => {
    const many = Array.from({ length: 8 }, (_, i) => `CWE-${1000 + i}`);
    expect(JSON.stringify(draftJsonSchema(many)).length).toBeLessThan(4 * 1024);
  });
});
