import { describe, expect, it } from "vitest";
import { EvidenceSchema, RetestSchema } from "@/domain/findings";
import { collectionSchemas } from "@/domain/types";

/* The retest fields are additive: evidence saved before them loads
   unchanged, and retests are a collection of their own. */

describe("retest records", () => {
  it("loads evidence saved before checks were recorded", () => {
    const old = { id: "ev_1", title: "HTTP · https://x.example", source: "builtin:http", capturedAt: 1, createdAt: 1 };
    expect(EvidenceSchema.parse(old).check).toBeUndefined();
  });

  it("keeps a built-in check's tool, target and scope revision, and refuses an unknown tool", () => {
    const row = { id: "ev_1", title: "t", capturedAt: 1, createdAt: 1 };
    const check = { tool: "tls", target: "app.example.com:443", scopeRevision: 3 };
    expect(EvidenceSchema.parse({ ...row, check }).check).toEqual(check);
    expect(EvidenceSchema.safeParse({ ...row, check: { tool: "nmap", target: "x" } }).success).toBe(false);
  });

  it("fills a retest's lists and refuses an outcome it does not know", () => {
    const row = { id: "rt_1", findingId: "f", engagementId: "e", at: 2, outcome: "partly_fixed", createdAt: 2 };
    expect(RetestSchema.parse(row)).toMatchObject({ note: "", before: [], after: [], checks: [], scopeRevision: 0 });
    expect(RetestSchema.safeParse({ ...row, outcome: "maybe" }).success).toBe(false);
    expect(collectionSchemas.retests).toBe(RetestSchema);
  });
});
