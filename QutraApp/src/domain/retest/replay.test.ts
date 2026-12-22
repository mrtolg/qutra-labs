import { describe, expect, it } from "vitest";
import { EvidenceSchema, type Evidence } from "@/domain/findings";
import { beforeIds, planRetest, replayKey, replayOf, type FileRunFacts } from "./replay";

const T = 1_700_000_000_000;

const ev = (fields: Partial<Evidence> & { id: string }): Evidence =>
  EvidenceSchema.parse({ title: fields.id, capturedAt: T, createdAt: T, findingId: "fnd_1", ...fields });

const runs = new Map<string, FileRunFacts>([
  ["run-exif", { descriptorId: "exiftool", fileId: "file_1" }],
  ["run-yara", { descriptorId: "yara", fileId: "file_2", rulesFileId: "file_rules" }],
]);

describe("replayOf", () => {
  it("replays a built-in check from the target it recorded", () => {
    const item = ev({ id: "ev_http", source: "builtin:http", check: { tool: "http", target: "https://app.example.com/", scopeRevision: 2 } });
    expect(replayOf(item, runs)).toEqual({
      replayable: true,
      replay: { kind: "check", tool: "http", target: "https://app.example.com/", scopeRevision: 2 },
    });
  });

  it("replays a program run on a file from the run's program, file and rules", () => {
    expect(replayOf(ev({ id: "ev_1", runId: "run-yara", source: "tool:yara" }), runs)).toEqual({
      replayable: true,
      replay: { kind: "file", runId: "run-yara", descriptorId: "yara", fileId: "file_2", rulesFileId: "file_rules" },
    });
  });

  it("says why other evidence is not replayable", () => {
    // A built-in result saved before checks were recorded: the target is only in its title.
    expect(replayOf(ev({ id: "a", source: "builtin:http", title: "HTTP · https://x.example" }), runs)).toEqual({ replayable: false, reason: "no_source" });
    expect(replayOf(ev({ id: "b", source: "import:sarif" }), runs)).toEqual({ replayable: false, reason: "no_source" });
    expect(replayOf(ev({ id: "c", source: "manual" }), runs)).toEqual({ replayable: false, reason: "no_source" });
    // A profile or form run: today's profile is not what produced it.
    expect(replayOf(ev({ id: "d", runId: "run-77", source: "run:run-77 (stdout)" }), runs)).toEqual({ replayable: false, reason: "run_inputs_not_kept" });
    // Qutra's own analysis of an unchanged file has nothing new to say.
    expect(replayOf(ev({ id: "e", runId: "ana-1", source: "analysis:strings" }), runs)).toEqual({ replayable: false, reason: "same_file" });
    // A program run the ledger does not list.
    expect(replayOf(ev({ id: "f", runId: "run-gone", source: "tool:exiftool" }), runs)).toEqual({ replayable: false, reason: "run_unknown" });
  });
});

describe("planRetest", () => {
  it("runs each check once, from its newest evidence, and lists the rest for a manual retest", () => {
    const check = { tool: "tls" as const, target: "app.example.com:443" };
    const evidence = [
      ev({ id: "tls_old", check, capturedAt: T }),
      ev({ id: "tls_new", check: { ...check, target: "APP.example.com:443" }, capturedAt: T + 10 }),
      ev({ id: "exif", runId: "run-exif", source: "tool:exiftool", capturedAt: T + 5 }),
      ev({ id: "note", source: "manual" }),
      ev({ id: "elsewhere", check }),
    ];
    const plan = planRetest({ evidenceIds: ["tls_old", "tls_new", "exif", "note"] }, evidence, runs);
    expect(plan.checks.map((c) => [c.key, c.latest.id])).toEqual([
      ["file:exiftool:file_1:", "exif"],
      ["check:tls:app.example.com:443", "tls_new"],
    ]);
    expect(plan.manual.map((m) => [m.evidence.id, m.reason])).toEqual([["note", "no_source"]]);
    expect(beforeIds(plan)).toEqual(["exif", "tls_new", "note"]);
  });

  it("takes evidence the finding shares with another one", () => {
    const shared = ev({ id: "tls", check: { tool: "tls", target: "app.example.com:443" }, findingId: "fnd_2" });
    expect(planRetest({ evidenceIds: ["tls"] }, [shared], runs).checks.map((c) => c.latest.id)).toEqual(["tls"]);
  });

  it("is empty for a finding without evidence", () => {
    expect(planRetest({ evidenceIds: [] }, [ev({ id: "loose" })], runs)).toEqual({ checks: [], manual: [] });
  });

  it("keys a check by tool and target, a file run by program, file and rules", () => {
    expect(replayKey({ kind: "check", tool: "rdap", target: " Example.com " })).toBe("check:rdap:example.com");
    expect(replayKey({ kind: "file", runId: "r", descriptorId: "yara", fileId: "f", rulesFileId: "x" })).toBe("file:yara:f:x");
  });
});
