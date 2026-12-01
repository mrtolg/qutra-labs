import { describe, expect, it } from "vitest";
import { readZip } from "@/test/readZip";
import { crc32, zipStore } from "./zipStore";

const bytes = (text: string) => new TextEncoder().encode(text);
const MODIFIED = new Date(2026, 11, 1, 14, 30, 10);

describe("crc32", () => {
  it("matches the standard check value", () => {
    expect(crc32(bytes("123456789"))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });
});

describe("zipStore", () => {
  it("writes entries a reader gets back byte for byte, in order", () => {
    const archive = zipStore(
      [
        { name: "[Content_Types].xml", data: bytes("<Types/>") },
        { name: "word/document.xml", data: bytes("<w:document>ğüşİ</w:document>") },
        { name: "empty.txt", data: new Uint8Array() },
      ],
      MODIFIED,
    );

    const entries = readZip(archive);
    expect(entries.map((entry) => entry.name)).toEqual(["[Content_Types].xml", "word/document.xml", "empty.txt"]);
    expect(new TextDecoder().decode(entries[1]!.data)).toBe("<w:document>ğüşİ</w:document>");
    expect(entries[2]!.data).toHaveLength(0);
  });

  it("starts with a local header and stores without compression", () => {
    const archive = zipStore([{ name: "a.txt", data: bytes("aaaa") }], MODIFIED);
    const view = new DataView(archive.buffer);
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    expect(view.getUint16(8, true)).toBe(0);
    // Header, name and data: nothing was squeezed.
    expect(archive.length).toBe(30 + 5 + 4 + 46 + 5 + 22);
  });

  it("records the modification time in the archive's own date format", () => {
    const archive = zipStore([{ name: "a.txt", data: bytes("a") }], MODIFIED);
    const view = new DataView(archive.buffer);
    const time = view.getUint16(10, true);
    const date = view.getUint16(12, true);
    expect(time).toBe((14 << 11) | (30 << 5) | 5);
    expect(date).toBe(((2026 - 1980) << 9) | (12 << 5) | 1);
  });

  it("marks a name that is not ASCII as UTF-8", () => {
    const archive = zipStore([{ name: "rapor-ğ.txt", data: bytes("x") }], MODIFIED);
    expect(new DataView(archive.buffer).getUint16(6, true) & 0x0800).toBe(0x0800);
    expect(readZip(archive)[0]!.name).toBe("rapor-ğ.txt");
  });

  it("refuses an empty or repeated name", () => {
    expect(() => zipStore([{ name: "", data: bytes("x") }])).toThrow(RangeError);
    expect(() =>
      zipStore([
        { name: "a.xml", data: bytes("x") },
        { name: "a.xml", data: bytes("y") },
      ]),
    ).toThrow(RangeError);
  });
});
