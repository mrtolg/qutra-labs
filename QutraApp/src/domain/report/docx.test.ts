import { describe, expect, it } from "vitest";
import { EvidenceSchema, FindingSchema } from "@/domain/findings";
import { EngagementSchema } from "@/domain/lab";
import { readZip } from "@/test/readZip";
import { buildDocx } from "./docx";
import { buildReportModel, type ReportModelInput, type RetestInput } from "./model";
import { DEFAULT_REPORT_OPTIONS } from "./select";

const T = 1_764_000_000_000;
const HASH = "0123456789abcdef".repeat(4);
const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const PKG_REL = "http://schemas.openxmlformats.org/package/2006/relationships";
const CT = "http://schemas.openxmlformats.org/package/2006/content-types";

const engagement = EngagementSchema.parse({
  id: "eng-1",
  title: "Corporate portal",
  clientLabel: "Example Ltd",
  createdAt: T,
  updatedAt: T,
});

const finding = FindingSchema.parse({
  id: "f-1",
  engagementId: "eng-1",
  title: "Admin panel without authentication",
  fingerprint: "fp-1",
  severity: "critical",
  status: "confirmed",
  description: "The panel answers without a session.\nSecond line.",
  remediation: "Require a login.",
  references: ["https://owasp.org/Top10/A01_2021-Broken_Access_Control/"],
  affectedTargets: ["portal.example.com"],
  firstSeen: T,
  lastSeen: T,
  createdAt: T,
  updatedAt: T,
});

const evidence = EvidenceSchema.parse({
  id: "ev-1",
  findingId: "f-1",
  engagementId: "eng-1",
  kind: "output",
  title: "HTTP · https://portal.example.com/admin",
  content: "HTTP/1.1 200 OK\nServer:\tnginx",
  sha256: HASH,
  source: "builtin:http",
  capturedAt: T,
  createdAt: T,
});

const model = (input: Partial<ReportModelInput> = {}) =>
  buildReportModel({
    engagement,
    findings: [finding],
    evidence: [evidence],
    options: { ...DEFAULT_REPORT_OPTIONS, mask: false },
    locationHidden: "[hidden]",
    now: T,
    ...input,
  });

const decode = (data: Uint8Array) => new TextDecoder().decode(data);

function parts(input: Partial<ReportModelInput> = {}, language = "en-US") {
  const entries = readZip(buildDocx(model(input), undefined, { language }));
  return new Map(entries.map((entry) => [entry.name, decode(entry.data)]));
}

function parse(xml: string): Document {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const error = doc.getElementsByTagName("parsererror")[0];
  if (error) throw new Error(error.textContent ?? "parse error");
  return doc;
}

/** The document's visible text, paragraph by paragraph. */
function paragraphs(xml: string): string[] {
  return [...parse(xml).getElementsByTagNameNS(W, "p")].map((p) =>
    [...p.getElementsByTagNameNS(W, "*")]
      .map((node) => (node.localName === "t" ? node.textContent : node.localName === "tab" ? "\t" : ""))
      .join(""),
  );
}

describe("buildDocx", () => {
  it("writes the parts of a minimal WordprocessingML package, content types first", () => {
    expect([...parts().keys()]).toEqual([
      "[Content_Types].xml",
      "_rels/.rels",
      "word/document.xml",
      "word/styles.xml",
      "word/numbering.xml",
      "word/footer1.xml",
      "word/_rels/document.xml.rels",
      "docProps/core.xml",
    ]);
  });

  it("writes every part as well-formed XML with a declaration", () => {
    for (const [name, xml] of parts()) {
      expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'), name).toBe(true);
      expect(() => parse(xml), name).not.toThrow();
    }
  });

  it("declares a content type for every part, and every relationship points at a part", () => {
    const files = parts();
    const types = parse(files.get("[Content_Types].xml")!);
    const overrides = [...types.getElementsByTagNameNS(CT, "Override")].map((o) => o.getAttribute("PartName"));
    const defaults = [...types.getElementsByTagNameNS(CT, "Default")].map((d) => d.getAttribute("Extension"));
    expect(defaults.sort()).toEqual(["rels", "xml"]);
    for (const name of files.keys()) {
      if (name.endsWith(".rels") || name === "[Content_Types].xml") continue;
      expect(overrides, name).toContain(`/${name}`);
    }
    for (const part of overrides) expect(files.has(part!.slice(1)), part!).toBe(true);

    const targets = (relsName: string, base: string) =>
      [...parse(files.get(relsName)!).getElementsByTagNameNS(PKG_REL, "Relationship")].map(
        (r) => base + r.getAttribute("Target"),
      );
    for (const target of [...targets("_rels/.rels", ""), ...targets("word/_rels/document.xml.rels", "word/")]) {
      expect(files.has(target), target).toBe(true);
    }
  });

  it("refers from the document only to relationships it declares", () => {
    const files = parts();
    const declared = [...parse(files.get("word/_rels/document.xml.rels")!).getElementsByTagNameNS(PKG_REL, "Relationship")].map(
      (r) => r.getAttribute("Id"),
    );
    const used = [...files.get("word/document.xml")!.matchAll(/r:id="([^"]+)"/g)].map((m) => m[1]);
    expect(used.length).toBeGreaterThan(0);
    for (const id of used) expect(declared).toContain(id);
  });

  it("holds the title, the finding, its evidence and the full hash", () => {
    const text = paragraphs(parts().get("word/document.xml")!).join("\n");
    expect(text).toContain("Corporate portal — report");
    expect(text).toContain("Example Ltd");
    expect(text).toContain("Admin panel without authentication");
    expect(text).toContain("The panel answers without a session.\nSecond line.");
    expect(text).toContain("A1 · HTTP · https://portal.example.com/admin");
    expect(text).toContain(HASH);
    expect(text).toContain("Server:\tnginx");
  });

  it("escapes markup in tool text and keeps it as text", () => {
    const hostile = `</w:t></w:r><w:r><w:t>injected & "quoted" 'x' <b>`;
    const files = parts({ findings: [{ ...finding, title: hostile }] });
    expect(paragraphs(files.get("word/document.xml")!)).toContain(hostile);
  });

  it("cleans characters XML forbids from tool output before they reach a part", () => {
    const files = parts({ evidence: [{ ...evidence, content: "\u001b[31mred\u001b[0m\u0000 bell\u0007 \uD800" }] });
    const xml = files.get("word/document.xml")!;
    expect(() => parse(xml)).not.toThrow();
    expect(paragraphs(xml)).toContain("�[31mred�[0m� bell� �");
  });

  it("uses heading styles, a findings table, monospace evidence and page breaks", () => {
    const files = parts();
    const doc = parse(files.get("word/document.xml")!);
    const styles = [...doc.getElementsByTagNameNS(W, "pStyle")].map((s) => s.getAttributeNS(W, "val"));
    expect(styles).toEqual(expect.arrayContaining(["Title", "Heading1", "Heading2", "Code"]));
    expect(doc.getElementsByTagNameNS(W, "tbl").length).toBeGreaterThanOrEqual(2);
    const breaks = [...doc.getElementsByTagNameNS(W, "br")].filter((br) => br.getAttributeNS(W, "type") === "page");
    expect(breaks.length).toBeGreaterThanOrEqual(2);
    const styleIds = [...parse(files.get("word/styles.xml")!).getElementsByTagNameNS(W, "style")].map((s) =>
      s.getAttributeNS(W, "styleId"),
    );
    for (const id of styles) expect(styleIds).toContain(id);
  });

  it("numbers pages in the footer", () => {
    const footer = parse(parts().get("word/footer1.xml")!);
    const field = footer.getElementsByTagNameNS(W, "fldSimple")[0];
    expect(field?.getAttributeNS(W, "instr")?.trim()).toBe("PAGE");
  });

  it("leaves the numbering part out when nothing is a list", () => {
    const files = parts({ findings: [{ ...finding, references: [] }], evidence: [{ ...evidence, findingId: "f-1", includeInReport: false }] });
    // The finding stands (evidence points at it) but has no reference or listed evidence.
    expect(files.has("word/numbering.xml")).toBe(false);
    expect(files.get("[Content_Types].xml")).not.toContain("numbering");
    expect(files.get("word/_rels/document.xml.rels")).not.toContain("numbering");
  });

  it("writes the retest section only when there are retests", () => {
    const retest: RetestInput = {
      findingId: "f-1",
      findingTitle: "Admin panel without authentication",
      outcome: "not_fixed",
      at: T,
      note: "Still answers.",
      before: [{ title: "Before", sha256: HASH }],
      after: [{ title: "After", sha256: "f".repeat(64) }],
    };
    expect(paragraphs(parts().get("word/document.xml")!)).not.toContain("Retest results");
    const text = paragraphs(parts({ retests: [retest] }).get("word/document.xml")!);
    expect(text).toContain("Retest results");
    expect(text.join("\n")).toContain("Not fixed");
    expect(text.join("\n")).toContain("f".repeat(64));
  });

  it("sets the document's language and its core properties", () => {
    const files = parts({}, "tr-TR");
    expect(files.get("word/styles.xml")).toContain('<w:lang w:val="tr-TR"/>');
    const core = parse(files.get("docProps/core.xml")!);
    expect(core.getElementsByTagNameNS("http://purl.org/dc/elements/1.1/", "title")[0]?.textContent).toBe(
      "Corporate portal — report",
    );
    expect(files.get("docProps/core.xml")).toContain(`<dcterms:created xsi:type="dcterms:W3CDTF">${new Date(T).toISOString().replace(/\.\d{3}Z$/, "Z")}</dcterms:created>`);
  });

  it("falls back to a plain language tag when given something else", () => {
    expect(parts({}, 'en"><x').get("word/styles.xml")).toContain('<w:lang w:val="en-US"/>');
  });
});
