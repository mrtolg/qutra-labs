import { describe, expect, it } from "vitest";
import { escapeXml, xmlSafe } from "./xml";

describe("xmlSafe", () => {
  it("replaces characters XML 1.0 forbids and keeps the rest", () => {
    expect(xmlSafe("a\u0000b\u001b[31mc\u0007\u000b\u000c")).toBe("a�b�[31mc���");
    expect(xmlSafe("tab\tline\nret\r")).toBe("tab\tline\nret\r");
    expect(xmlSafe("￾￿")).toBe("��");
    expect(xmlSafe("ğüşİ — 🔒 ok")).toBe("ğüşİ — 🔒 ok");
  });

  it("replaces a lone surrogate but keeps a pair", () => {
    expect(xmlSafe("x\uD800y\uDC00z")).toBe("x�y�z");
    expect(xmlSafe("🔒")).toBe("🔒");
  });
});

describe("escapeXml", () => {
  it("escapes markup characters after cleaning", () => {
    expect(escapeXml(`<a href="x">&'\u0001</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&apos;�&lt;/a&gt;");
  });
});
