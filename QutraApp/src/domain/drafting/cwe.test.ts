import { describe, expect, it } from "vitest";
import { CweCatalogSchema, loadCweCatalog, rankCwe, type CweEntry } from "./cwe";

const catalog: CweEntry[] = [
  {
    id: "CWE-22",
    name: "Improper Limitation of a Pathname to a Restricted Directory ('Path Traversal')",
    description: "The product uses external input to construct a pathname that resolves outside a restricted directory.",
  },
  {
    id: "CWE-79",
    name: "Improper Neutralization of Input During Web Page Generation ('Cross-site Scripting')",
    description: "The product does not neutralize user-controllable input before it is placed in output served to other users.",
  },
  {
    id: "CWE-200",
    name: "Exposure of Sensitive Information to an Unauthorized Actor",
    description: "The product exposes sensitive information, such as a version banner, to an actor not authorized to see it.",
  },
  {
    id: "CWE-319",
    name: "Cleartext Transmission of Sensitive Information",
    description: "The product transmits sensitive data in cleartext over an unencrypted channel.",
  },
  {
    id: "CWE-1104",
    name: "Use of Unmaintained Third Party Components",
    description: "The product relies on a third-party component that is outdated or no longer maintained.",
  },
];

describe("rankCwe", () => {
  it("puts the entry whose name the evidence repeats first", () => {
    const text = "GET /cgi-bin/.%2e/.%2e/etc/passwd returned 200: path traversal outside the web root directory.";
    expect(rankCwe(text, catalog, 3)[0].id).toBe("CWE-22");
  });

  it("returns at most k entries and only those with a match", () => {
    const text = "Server banner discloses version information. The page is served over cleartext HTTP.";
    const ranked = rankCwe(text, catalog, 2);
    expect(ranked).toHaveLength(2);
    expect(ranked.map((e) => e.id).sort()).toEqual(["CWE-200", "CWE-319"]);
  });

  it("offers nothing when nothing matches, or when there is no catalog", () => {
    expect(rankCwe("qwerty zxcv", catalog)).toEqual([]);
    expect(rankCwe("path traversal", [])).toEqual([]);
  });

  it("does not match on common words such as 'the' or 'product'", () => {
    expect(rankCwe("the product uses the", catalog)).toEqual([]);
  });

  it("breaks ties by the lower id so the order is stable", () => {
    const twins: CweEntry[] = [
      { id: "CWE-300", name: "Alpha widget", description: "" },
      { id: "CWE-30", name: "Alpha widget", description: "" },
    ];
    expect(rankCwe("alpha", twins).map((e) => e.id)).toEqual(["CWE-30", "CWE-300"]);
  });
});

describe("loadCweCatalog", () => {
  it("is empty until a catalog file is bundled", async () => {
    expect(await loadCweCatalog()).toEqual([]);
  });

  it("validates the catalog shape", () => {
    expect(CweCatalogSchema.safeParse(catalog).success).toBe(true);
    expect(CweCatalogSchema.safeParse([{ id: "79", name: "x", description: "" }]).success).toBe(false);
  });
});
