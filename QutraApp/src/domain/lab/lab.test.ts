import { describe, expect, it } from "vitest";
import { evaluateTarget, normalizeTarget, scopeReach, targetMatchesPattern } from "./scope";
import {
  assertTransition,
  canTransition,
  InvalidRunTransition,
  isTerminal,
  reconcileOnRestart,
} from "./runState";
import { buildCommand } from "./command";
import { collectionSchemas } from "../types";
import { AuthorizationScopeSchema, ToolProfileSchema } from "../lab";

/* ---------- scope / target normalization ---------- */

describe("normalizeTarget", () => {
  it("classifies loopback, private and public hosts", () => {
    expect(normalizeTarget("localhost").location).toBe("loopback");
    expect(normalizeTarget("127.0.0.1").location).toBe("loopback");
    expect(normalizeTarget("10.1.2.3").location).toBe("private");
    expect(normalizeTarget("192.168.1.10").location).toBe("private");
    expect(normalizeTarget("172.16.0.9").location).toBe("private");
    expect(normalizeTarget("8.8.8.8").location).toBe("public");
    expect(normalizeTarget("example.com").location).toBe("public");
  });

  it("classifies URLs, CIDRs and files", () => {
    const url = normalizeTarget("https://localhost:3000/app");
    expect(url.kind).toBe("url");
    expect(url.location).toBe("loopback");
    expect(url.host).toBe("localhost");

    const cidr = normalizeTarget("192.168.0.0/24");
    expect(cidr.kind).toBe("cidr");
    expect(cidr.location).toBe("private");

    const file = normalizeTarget("C:\\scans\\out.xml");
    expect(file.kind).toBe("file");
    expect(file.location).toBe("local");
  });

  it("calls a range private only when all of it is private", () => {
    // A short prefix reaches past the private block it starts in: 10.0.0.0/0
    // is the whole IPv4 space.
    expect(normalizeTarget("10.0.0.0/0").location).toBe("public");
    expect(normalizeTarget("10.0.0.0/7").location).toBe("public");
    expect(normalizeTarget("10.0.0.0/8").location).toBe("private");
    expect(normalizeTarget("172.16.0.0/11").location).toBe("public");
    expect(normalizeTarget("172.16.0.0/12").location).toBe("private");
    expect(normalizeTarget("192.168.0.0/15").location).toBe("public");
    expect(normalizeTarget("192.168.4.0/22").location).toBe("private");
    expect(normalizeTarget("169.254.0.0/16").location).toBe("private");
    expect(normalizeTarget("127.0.0.0/7").location).toBe("public");
    expect(normalizeTarget("127.0.0.0/8").location).toBe("loopback");
    expect(normalizeTarget("127.0.0.1/32").location).toBe("loopback");
    expect(normalizeTarget("10.0.0.1-50").location).toBe("private");
    expect(normalizeTarget("172.31.255.1-172.32.0.9").location).toBe("public");
    // Not a range at all.
    expect(normalizeTarget("10.0.0.50-1").location).toBe("unknown");
    expect(normalizeTarget("10.0.0.0/33").location).toBe("unknown");
  });

  it("treats a path on another machine as that machine, not as a local file", () => {
    const unc = normalizeTarget("\\\\files.example.com\\share\\a.pcap");
    expect(unc.kind).toBe("file");
    expect(unc.location).toBe("public");
    expect(unc.host).toBe("files.example.com");
    expect(normalizeTarget("\\\\10.0.0.5\\share").location).toBe("private");
    expect(normalizeTarget("//8.8.8.8/share/x").location).toBe("public");
    expect(normalizeTarget("file://203.0.113.9/share/x").location).toBe("public");
    expect(normalizeTarget("\\\\localhost\\c$\\x").location).toBe("loopback");
    // These stay on this machine.
    expect(normalizeTarget("file:///C:/scans/out.xml").location).toBe("local");
    expect(normalizeTarget("file://localhost/C:/scans/out.xml").location).toBe("local");
    expect(normalizeTarget("\\\\?\\C:\\scans\\out.xml").location).toBe("local");
    expect(normalizeTarget("\\\\.\\pipe\\x").location).toBe("local");
    expect(normalizeTarget("/home/me/out.xml").location).toBe("local");
  });
});

describe("targetMatchesPattern", () => {
  it("matches exact, CIDR, bare-domain and wildcard patterns", () => {
    expect(targetMatchesPattern(normalizeTarget("203.0.113.5"), "203.0.113.0/24")).toBe(true);
    expect(targetMatchesPattern(normalizeTarget("203.0.114.5"), "203.0.113.0/24")).toBe(false);
    expect(targetMatchesPattern(normalizeTarget("app.example.com"), "example.com")).toBe(true);
    expect(targetMatchesPattern(normalizeTarget("example.com"), "example.com")).toBe(true);
    expect(targetMatchesPattern(normalizeTarget("api.example.com"), "*.example.com")).toBe(true);
    expect(targetMatchesPattern(normalizeTarget("evil.com"), "example.com")).toBe(false);
  });
});

const baseScope = () =>
  AuthorizationScopeSchema.parse({
    id: "sc1",
    engagementId: "e1",
    testerAck: true,
    allowedTargets: [],
    excludedTargets: [],
    createdAt: 0,
    updatedAt: 0,
  });

describe("evaluateTarget", () => {
  it("allows local targets without any scope but blocks public ones", () => {
    expect(evaluateTarget("127.0.0.1", undefined).allowed).toBe(true);
    expect(evaluateTarget("C:/x/y.pcap", undefined).reason).toBe("allowed_local");
    const pub = evaluateTarget("scanme.example.com", undefined);
    expect(pub.allowed).toBe(false);
    expect(pub.reason).toBe("no_scope");
  });

  it("permits a public target only with an explicit allow entry", () => {
    const scope = { ...baseScope(), allowedTargets: ["scanme.nmap.org"] };
    expect(evaluateTarget("scanme.nmap.org", scope).reason).toBe("allowed_in_scope");
    expect(evaluateTarget("other.public.com", scope).reason).toBe("out_of_scope");
  });

  it("lets exclusion win over allow", () => {
    const scope = {
      ...baseScope(),
      allowedTargets: ["10.0.0.0/8"],
      excludedTargets: ["10.0.0.5"],
    };
    expect(evaluateTarget("10.0.0.5", scope).reason).toBe("excluded");
    expect(evaluateTarget("10.0.0.6", scope).allowed).toBe(true);
  });

  describe("exclusions", () => {
    const excluded = (entry: string, target: string, allow: string[] = ["example.com", "203.0.113.0/24"]) =>
      evaluateTarget(target, { ...baseScope(), allowedTargets: allow, excludedTargets: [entry] }).reason;

    it("block a range that contains an excluded address, or shares any with an excluded range", () => {
      expect(excluded("10.0.0.5", "10.0.0.0/24")).toBe("excluded");
      expect(excluded("10.0.0.0/24", "10.0.0.128/25")).toBe("excluded");
      expect(excluded("10.0.0.128/25", "10.0.0.0/24")).toBe("excluded");
      expect(excluded("203.0.113.9", "203.0.113.0/28", ["203.0.113.0/28"])).toBe("excluded");
      expect(excluded("10.0.0.0/24", "10.0.1.0/24")).toBe("allowed_local");
      expect(excluded("10.0.0.0/24", "10.0.0.255")).toBe("excluded");
      expect(excluded("10.0.0.0/24", "10.0.1.0")).toBe("allowed_local");
    });

    it("may be written as a dashed range", () => {
      expect(excluded("10.0.0.1-50", "10.0.0.5")).toBe("excluded");
      expect(excluded("10.0.0.1-10.0.0.50", "10.0.0.48/29")).toBe("excluded");
      expect(excluded("10.0.0.1-50", "10.0.0.51")).toBe("allowed_local");
      expect(excluded("10.0.0.5", "10.0.0.1-50")).toBe("excluded");
      expect(excluded("203.0.113.5", "203.0.113.1-50", ["203.0.113.1-50"])).toBe("excluded");
    });

    it("block a network path to a machine in an excluded range", () => {
      expect(excluded("10.0.0.0/24", "\\\\10.0.0.5\\share")).toBe("excluded");
    });

    it("do not depend on how a name is written", () => {
      expect(excluded("prod.example.com.", "prod.example.com")).toBe("excluded");
      expect(excluded("prod.example.com", "prod.example.com.")).toBe("excluded");
      expect(excluded("bücher.example.com", "xn--bcher-kva.example.com")).toBe("excluded");
      expect(excluded("xn--bcher-kva.example.com", "https://BÜCHER.example.com/x")).toBe("excluded");
      expect(excluded("*.prod.example.com.", "a.prod.example.com")).toBe("excluded");
    });

    it("do not depend on how an address is written", () => {
      expect(excluded("10.0.0.5", "http://167772165/")).toBe("excluded");
      expect(excluded("10.0.0.5", "[::ffff:10.0.0.5]")).toBe("excluded");
      expect(excluded("::1", "http://[0:0:0:0:0:0:0:1]:8080/")).toBe("excluded");
      expect(excluded("2001:db8::/32", "2001:db8:1::5", ["2001:db8::/16"])).toBe("excluded");
    });
  });

  it("tells IPv6 addresses apart", () => {
    const scope = { ...baseScope(), allowedTargets: ["2001:db8::1"] };
    expect(evaluateTarget("2001:db8::1", scope).reason).toBe("allowed_in_scope");
    expect(evaluateTarget("https://[2001:db8::1]:8443/x", scope).reason).toBe("allowed_in_scope");
    expect(evaluateTarget("2001:db8::2", scope).reason).toBe("out_of_scope");
    expect(evaluateTarget("2001:4860:4860::8888", scope).reason).toBe("out_of_scope");
    expect(evaluateTarget("2001:db8::/64", scope).reason).toBe("out_of_scope");
    const range = { ...baseScope(), allowedTargets: ["2001:db8::/32"] };
    expect(evaluateTarget("2001:db8:ffff::1", range).reason).toBe("allowed_in_scope");
    expect(evaluateTarget("2001:db9::1", range).reason).toBe("out_of_scope");
    expect(evaluateTarget("::1", undefined).reason).toBe("allowed_local");
    expect(evaluateTarget("http://[::1]:8080/", undefined).reason).toBe("allowed_local");
  });

  it("allows a smaller range inside an allowed one, and nothing past its edge", () => {
    const scope = { ...baseScope(), allowedTargets: ["203.0.113.0/25"] };
    expect(evaluateTarget("203.0.113.64/26", scope).reason).toBe("allowed_in_scope");
    expect(evaluateTarget("203.0.113.0/24", scope).reason).toBe("out_of_scope");
    expect(evaluateTarget("203.0.113.127", scope).reason).toBe("allowed_in_scope");
    expect(evaluateTarget("203.0.113.128", scope).reason).toBe("out_of_scope");
    expect(evaluateTarget("203.0.113.1-127", scope).reason).toBe("allowed_in_scope");
    expect(evaluateTarget("203.0.113.1-128", scope).reason).toBe("out_of_scope");
  });

  it("reads an address as the tools do", () => {
    // Octets with a leading zero are octal: 010.0.0.5 is 8.0.0.5.
    expect(evaluateTarget("010.0.0.5", undefined).reason).toBe("no_scope");
    // A backslash ends the host in a URL, so this one goes to evil.test.
    const scope = { ...baseScope(), allowedTargets: ["example.com"] };
    expect(evaluateTarget("http://evil.test\\@example.com/", scope).reason).toBe("out_of_scope");
  });

  it("enforces acknowledgment, expiry and the time window", () => {
    expect(evaluateTarget("8.8.8.8", { ...baseScope(), testerAck: false }).reason).toBe(
      "no_acknowledgment",
    );
    expect(
      evaluateTarget("8.8.8.8", { ...baseScope(), expiresAt: 100 }, 200).reason,
    ).toBe("scope_expired");
    expect(
      evaluateTarget("8.8.8.8", { ...baseScope(), windowStart: 500 }, 200).reason,
    ).toBe("outside_window");
  });

  it("does not let a range or a network path past the scope as local", () => {
    expect(evaluateTarget("10.0.0.0/0", undefined).reason).toBe("no_scope");
    expect(evaluateTarget("10.0.0.0/0", { ...baseScope(), testerAck: false }).reason).toBe(
      "no_acknowledgment",
    );
    expect(evaluateTarget("10.0.0.0/0", baseScope()).reason).toBe("out_of_scope");
    expect(evaluateTarget("\\\\files.example.com\\share", undefined).reason).toBe("no_scope");
    const scope = { ...baseScope(), allowedTargets: ["files.example.com"] };
    expect(evaluateTarget("\\\\files.example.com\\share", scope).reason).toBe("allowed_in_scope");
  });

  it("records the scope revision on every decision made against a scope", () => {
    const scope = { ...baseScope(), revision: 4, allowedTargets: ["8.8.8.8"] };
    expect(evaluateTarget("8.8.8.8", scope).scopeRevision).toBe(4);
  });
});

describe("scopeReach", () => {
  it("reaches nothing without a scope, or once it expired or is outside its window", () => {
    expect(scopeReach(undefined)).toEqual({ kind: "none", reason: "no_scope" });
    expect(scopeReach({ ...baseScope(), expiresAt: 100 }, 200)).toEqual({
      kind: "none",
      reason: "scope_expired",
    });
    expect(scopeReach({ ...baseScope(), windowStart: 500 }, 200)).toEqual({
      kind: "none",
      reason: "outside_window",
    });
    // evaluateTarget agrees: even a local target is refused then.
    expect(evaluateTarget("10.0.0.5", { ...baseScope(), expiresAt: 100 }, 200).allowed).toBe(false);
  });

  it("reaches local and private addresses with an empty or unacknowledged scope", () => {
    expect(scopeReach(baseScope())).toEqual({ kind: "local", unconfirmed: [] });
    const pending = { ...baseScope(), testerAck: false, allowedTargets: ["scanme.nmap.org"] };
    expect(scopeReach(pending)).toEqual({ kind: "local", unconfirmed: ["scanme.nmap.org"] });
    // evaluateTarget agrees: 10.0.0.0/8 runs, the listed name waits.
    expect(evaluateTarget("10.0.0.0/8", pending).allowed).toBe(true);
    expect(evaluateTarget("scanme.nmap.org", pending).reason).toBe("no_acknowledgment");
  });

  it("reaches the listed targets once acknowledged, and local ones too", () => {
    const scope = { ...baseScope(), allowedTargets: ["scanme.nmap.org"] };
    expect(scopeReach(scope)).toEqual({ kind: "listed", allowed: ["scanme.nmap.org"] });
    expect(evaluateTarget("192.168.0.0/16", scope).allowed).toBe(true);
  });
});

/* ---------- run state machine ---------- */

describe("run state machine", () => {
  it("permits valid transitions and rejects invalid ones", () => {
    expect(canTransition("draft", "validated")).toBe(true);
    expect(canTransition("running", "succeeded")).toBe(true);
    expect(canTransition("draft", "running")).toBe(false);
    expect(canTransition("succeeded", "running")).toBe(false);
    expect(() => assertTransition("draft", "running")).toThrow(InvalidRunTransition);
  });

  it("knows terminal states and reconciles orphans on restart", () => {
    expect(isTerminal("succeeded")).toBe(true);
    expect(isTerminal("running")).toBe(false);
    expect(reconcileOnRestart("running")).toBe("orphaned");
    expect(reconcileOnRestart("starting")).toBe("orphaned");
    expect(reconcileOnRestart("succeeded")).toBe("succeeded");
  });
});

/* ---------- command builder ---------- */

function profile(args: unknown[], values: Record<string, string> = {}) {
  return ToolProfileSchema.parse({
    id: "p1",
    installationId: "i1",
    name: "p",
    args,
    values,
    createdAt: 0,
    updatedAt: 0,
  });
}

describe("buildCommand", () => {
  it("names the sensitive values exactly as they go into argv, for Rust to redact", () => {
    const p = profile(
      [
        { id: "pw", name: "Password", flag: "--password", type: "string", order: 1, sensitive: true },
        { id: "keys", name: "Keys", flag: "-k", type: "string", order: 2, sensitive: true, repeatable: true },
        { id: "host", name: "Host", flag: "", type: "target", order: 3 },
      ],
      { pw: "  hunter22 ", keys: "alpha1, beta2", host: "10.0.0.5" },
    );
    const built = buildCommand(p);
    expect(built.argv).toEqual(["--password", "hunter22", "-k", "alpha1", "-k", "beta2", "10.0.0.5"]);
    // Trimmed and split as in argv, so an exact replace in Rust finds them.
    expect(built.sensitive).toEqual(["hunter22", "alpha1", "beta2"]);
  });

  it("emits flag+value pairs and quotes the preview", () => {
    const p = profile(
      [
        { id: "a", name: "Ports", flag: "-p", type: "port_range", order: 1 },
        { id: "b", name: "Target", flag: "", type: "target", order: 2 },
      ],
      { a: "80,443", b: "scanme.example.com" },
    );
    const built = buildCommand(p, { executableLabel: "nmap" });
    expect(built.errors).toEqual([]);
    expect(built.argv).toEqual(["-p", "80,443", "scanme.example.com"]);
    expect(built.preview).toBe("nmap -p 80,443 scanme.example.com");
  });

  it("flags a missing required argument", () => {
    const p = profile([{ id: "a", name: "Target", type: "target", required: true, order: 1 }]);
    const built = buildCommand(p);
    expect(built.errors[0]).toMatchObject({ argId: "a", message: "is required" });
    expect(built.argv).toEqual([]);
  });

  it("validates integers, ports, durations and rejects traversal", () => {
    expect(buildCommand(profile([{ id: "a", name: "N", type: "integer", order: 1 }], { a: "x" })).errors).toHaveLength(1);
    expect(buildCommand(profile([{ id: "a", name: "P", type: "port_range", order: 1 }], { a: "70000" })).errors).toHaveLength(1);
    expect(buildCommand(profile([{ id: "a", name: "F", type: "file", order: 1 }], { a: "../etc/passwd" })).errors).toHaveLength(1);
    expect(buildCommand(profile([{ id: "a", name: "D", type: "duration", order: 1 }], { a: "30s" })).errors).toHaveLength(0);
  });

  it("handles booleans (flag only) and repeatable values", () => {
    const boolT = buildCommand(profile([{ id: "a", name: "V", flag: "-v", type: "boolean", order: 1 }], { a: "true" }));
    expect(boolT.argv).toEqual(["-v"]);
    const boolF = buildCommand(profile([{ id: "a", name: "V", flag: "-v", type: "boolean", order: 1 }], { a: "false" }));
    expect(boolF.argv).toEqual([]);
    const rep = buildCommand(profile([{ id: "a", name: "Script", flag: "--script", type: "string", repeatable: true, order: 1 }], { a: "http-title, ssl-cert" }));
    expect(rep.argv).toEqual(["--script", "http-title", "--script", "ssl-cert"]);
  });

  it("quotes tokens containing spaces in the preview only", () => {
    const p = profile([{ id: "a", name: "Out", flag: "-o", type: "string", order: 1 }], { a: "my report.txt" });
    const built = buildCommand(p, { executableLabel: "tool" });
    expect(built.argv).toEqual(["-o", "my report.txt"]);
    expect(built.preview).toBe('tool -o "my report.txt"');
  });
});

/* ---------- registry integration ---------- */

describe("lab collection registry", () => {
  it("registers all lab collections", () => {
    for (const name of [
      "engagements",
      "authorizationScopes",
      "assets",
      "targets",
      "services",
      "toolDefinitions",
      "toolInstallations",
      "toolProfiles",
      "installationBindings",
      "toolRuns",
      "artifacts",
    ] as const) {
      expect(collectionSchemas[name]).toBeDefined();
    }
  });
});
