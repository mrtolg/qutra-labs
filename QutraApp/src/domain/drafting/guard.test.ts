import { describe, expect, it } from "vitest";
import { EvidenceSchema } from "@/domain/findings";
import { packEvidence } from "./pack";
import type { ModelDraft } from "./schema";
import {
  BLOCKING_FLAG_KINDS,
  FLAG_KINDS,
  flagKey,
  isBlocking,
  reviewCited,
  reviewDraft,
  type ReviewContext,
} from "./guard";

const T = 1_700_000_000_000;

const NMAP = `Nmap scan report for 10.0.5.12
PORT     STATE SERVICE VERSION
22/tcp   open  ssh     OpenSSH 8.2p1 Ubuntu 4ubuntu0.5
8080/tcp open  http    Apache httpd 2.4.49 ((Unix))`;

const HEADERS = `HTTP/1.1 200 OK
Date: Tue, 01 Dec 2026 08:00:00 GMT
Server: Apache/2.4.49 (Unix)
X-Powered-By: PHP/7.4.3
Content-Type: text/html; charset=UTF-8`;

const TLS = `Connected to mail.example.org:443
Protocol  : TLSv1.0
Cipher    : TLS_RSA_WITH_3DES_EDE_CBC_SHA
Not After : Jan  1 00:00:00 2026 GMT`;

const pack = packEvidence(
  [
    ["ev-nmap", "nmap -sV 10.0.5.12", NMAP],
    ["ev-headers", "curl -I http://10.0.5.12:8080/", HEADERS],
    ["ev-tls", "openssl s_client mail.example.org", TLS],
  ].map(([id, title, content]) =>
    EvidenceSchema.parse({ id, title, content, capturedAt: T, createdAt: T }),
  ),
);

const context: ReviewContext = {
  knownCves: new Set(["CVE-2021-42013"]),
  allowedCwe: new Set(["CWE-22", "CWE-200"]),
  targets: ["10.0.5.12", "portal.example.com"],
};

function draft(change: Partial<ModelDraft> = {}): ModelDraft {
  return {
    title: "Apache 2.4.49 on 10.0.5.12",
    severity: "high",
    severityReason: { text: "The server runs Apache 2.4.49.", cites: ["E1"] },
    description: [
      { text: "Apache 2.4.49 is exposed on 10.0.5.12:8080.", cites: ["E1"] },
      { text: "The X-Powered-By header reveals PHP/7.4.3.", cites: ["E2"] },
    ],
    impact: [{ text: "The server discloses its version.", cites: ["E2"] }],
    remediation: [{ text: "Upgrade Apache httpd to a supported release.", cites: [] }],
    affected: ["10.0.5.12:8080"],
    cwe: ["CWE-200"],
    ...change,
  };
}

const kinds = (change: Partial<ModelDraft>, ctx: ReviewContext = context) =>
  reviewDraft(draft(change), pack, ctx).flags.map((f) => [f.field, f.index, f.kind, f.detail]);

describe("reviewDraft", () => {
  it("passes a draft whose every fact is in the evidence it cites", () => {
    const reviewed = reviewDraft(draft(), pack, context);
    expect(reviewed.flags).toEqual([{ field: "remediation", index: 0, kind: "advice" }]);
    expect(reviewed.blocking).toBe(0);
    expect(reviewed.draft).toEqual(draft());
  });

  describe("no_citation", () => {
    it.each<[string, Partial<ModelDraft>, string, number | undefined]>([
      ["a description sentence", { description: [{ text: "Directory listing is on.", cites: [] }] }, "description", 0],
      ["an impact sentence", { impact: [{ text: "Attackers may read files.", cites: [] }] }, "impact", 0],
      ["the severity reason", { severityReason: { text: "It is remotely exploitable.", cites: [] } }, "severityReason", undefined],
    ])("flags %s that cites nothing", (_name, change, field, index) => {
      expect(kinds(change)).toContainEqual([field, index, "no_citation", undefined]);
    });
  });

  describe("unknown_label", () => {
    it("flags a label that was not in the pack", () => {
      expect(kinds({ impact: [{ text: "Files can be read.", cites: ["E2", "E9"] }] })).toEqual([
        ["impact", 0, "unknown_label", "E9"],
        ["remediation", 0, "advice", undefined],
      ]);
    });

    it("checks labels on remediation sentences too", () => {
      expect(kinds({ remediation: [{ text: "Patch it.", cites: ["E4"] }] })).toEqual([
        ["remediation", 0, "unknown_label", "E4"],
      ]);
    });
  });

  describe("not_in_evidence", () => {
    it.each<[string, string, string[], string[]]>([
      ["a version the evidence does not show", "Apache 2.4.50 is exposed.", ["E1"], ["2.4.50"]],
      ["a fact that is in another entry than the one cited", "PHP/7.4.3 is in use.", ["E1"], ["7.4.3"]],
      ["a port the scan did not report", "Port 8443 serves the admin panel.", ["E1"], ["8443"]],
      ["an address one digit off", "The host 10.0.5.1 is affected.", ["E1"], ["10.0.5.1"]],
      ["a path nothing mentions", "The file /etc/shadow is readable.", ["E1"], ["/etc/shadow"]],
      ["a header the response lacks", "Strict-Transport-Security is set.", ["E2"], ["Strict-Transport-Security"]],
      ["a backticked banner written differently", "The banner is `nginx 1.18.0`.", ["E2"], ["nginx 1.18.0"]],
      ["an IPv6 address", "It also answers on 2001:db8::5.", ["E1"], ["2001:db8::5"]],
      ["a URL with a path", "See http://10.0.5.12:8080/cgi-bin/test.cgi for the proof.", ["E2"], [
        "http://10.0.5.12:8080/cgi-bin/test.cgi",
      ]],
    ])("flags %s", (_name, text, cites, missing) => {
      const flags = kinds({ description: [{ text, cites }] }).filter((f) => f[2] === "not_in_evidence");
      expect(flags).toEqual(missing.map((m) => ["description", 0, "not_in_evidence", m]));
    });

    it.each<[string, string, string[]]>([
      ["prose without a hard fact", "The server discloses its version.", ["E2"]],
      ["a fact found in one of several cited entries", "Apache 2.4.49 also sends X-Powered-By.", ["E1", "E2"]],
      ["a port written another way", "Port 8080 runs Apache httpd.", ["E1"]],
      ["a TLS version from openssl output", "The endpoint accepts TLS 1.0 on port 443.", ["E3"]],
      ["a host that is an investigation target", "portal.example.com fronts this server.", ["E1"]],
      ["an address with its port", "The service at 10.0.5.12:8080 is reachable.", ["E2"]],
      ["a header in another case", "The x-powered-by header is present.", ["E2"]],
    ])("accepts %s", (_name, text, cites) => {
      expect(kinds({ description: [{ text, cites }] }).filter((f) => f[2] === "not_in_evidence")).toEqual([]);
    });

    it("checks facts against the whole evidence, not only the part sent", () => {
      const long = `${"filler line\n".repeat(3_000)}Server: lighttpd/1.4.59\n${"more filler\n".repeat(3_000)}`;
      const small = packEvidence(
        [EvidenceSchema.parse({ id: "big", title: "dump", content: long, capturedAt: T, createdAt: T })],
        2_000,
      );
      expect(small.entries[0].text).not.toContain("1.4.59");
      const reviewed = reviewDraft(
        draft({
          title: "lighttpd",
          severityReason: { text: "Old server.", cites: ["E1"] },
          description: [{ text: "lighttpd 1.4.59 answers.", cites: ["E1"] }],
          impact: [],
          affected: [],
          cwe: [],
        }),
        small,
        context,
      );
      expect(reviewed.flags.filter((f) => f.kind === "not_in_evidence")).toEqual([]);
    });

    it("checks the title against all the evidence", () => {
      expect(kinds({ title: "Apache 2.4.51 on 10.0.5.12" })).toContainEqual([
        "title",
        undefined,
        "not_in_evidence",
        "2.4.51",
      ]);
    });

    it("does not fact-check remediation, which names what to upgrade to", () => {
      expect(kinds({ remediation: [{ text: "Upgrade to Apache 2.4.51 or later.", cites: ["E1"] }] })).toEqual([]);
    });
  });

  describe("unknown_cve", () => {
    it("rejects a CVE that only the model mentions, but keeps the sentence", () => {
      const sentence = { text: "This is CVE-2021-99999.", cites: ["E1"] };
      const reviewed = reviewDraft(draft({ description: [sentence] }), pack, context);
      expect(reviewed.flags).toContainEqual({
        field: "description",
        index: 0,
        kind: "unknown_cve",
        detail: "CVE-2021-99999",
      });
      expect(reviewed.draft.description).toEqual([sentence]);
      expect(reviewed.cves).toEqual([]);
      expect(reviewed.rejected).toContainEqual({ kind: "cve", value: "CVE-2021-99999", field: "description", index: 0 });
    });

    it("accepts a CVE from the dependency audit or the evidence text", () => {
      const withComment = packEvidence([
        EvidenceSchema.parse({
          id: "src",
          title: "index.php",
          content: "<!-- patched for cve-2019-11043 -->",
          capturedAt: T,
          createdAt: T,
        }),
      ]);
      const reviewed = reviewDraft(
        draft({
          title: "PHP-FPM",
          severityReason: { text: "CVE-2019-11043 is noted.", cites: ["E1"] },
          description: [{ text: "The page refers to CVE-2019-11043.", cites: ["E1"] }],
          impact: [{ text: "See CVE-2021-42013.", cites: ["E1"] }],
          affected: [],
          cwe: [],
        }),
        withComment,
        context,
      );
      expect(reviewed.flags.filter((f) => f.kind === "unknown_cve")).toEqual([]);
      expect(reviewed.cves).toEqual(["CVE-2019-11043", "CVE-2021-42013"]);
    });

    it("finds a CVE in the title and in advice too", () => {
      const flags = kinds({
        title: "CVE-2020-0001 on 10.0.5.12",
        remediation: [{ text: "Apply the fix for CVE-2020-0002.", cites: [] }],
      }).filter((f) => f[2] === "unknown_cve");
      expect(flags).toEqual([
        ["title", undefined, "unknown_cve", "CVE-2020-0001"],
        ["remediation", 0, "unknown_cve", "CVE-2020-0002"],
      ]);
    });
  });

  describe("cwe_not_offered", () => {
    it("removes a CWE outside the offered candidates", () => {
      const reviewed = reviewDraft(draft({ cwe: ["CWE-200", "CWE-79"] }), pack, context);
      expect(reviewed.draft.cwe).toEqual(["CWE-200"]);
      expect(reviewed.flags).toContainEqual({ field: "cwe", index: 1, kind: "cwe_not_offered", detail: "CWE-79" });
      expect(reviewed.rejected).toContainEqual({ kind: "cwe", value: "CWE-79", field: "cwe", index: 1 });
    });

    it("allows no CWE at all when none was offered", () => {
      const reviewed = reviewDraft(draft(), pack, { ...context, allowedCwe: new Set() });
      expect(reviewed.draft.cwe).toEqual([]);
      expect(reviewed.flags.map((f) => f.kind)).toContain("cwe_not_offered");
    });
  });

  describe("affected_not_found", () => {
    it.each<[string, boolean]>([
      ["10.0.5.12:8080", true],
      ["10.0.5.12", true],
      ["portal.example.com", true],
      ["mail.example.org:443", true],
      ["http://10.0.5.12:8080/", true],
      ["10.0.5.13", false],
      ["intranet.example.com", false],
      ["10.0.5.12:9090", false],
    ])("%s found: %s", (item, found) => {
      const reviewed = reviewDraft(draft({ affected: [item] }), pack, context);
      expect(reviewed.draft.affected).toEqual(found ? [item] : []);
      expect(reviewed.flags.some((f) => f.kind === "affected_not_found")).toBe(!found);
    });
  });

  it("does not count checked flags as blocking and reports them apart", () => {
    const change = { description: [{ text: "Apache 2.4.50 is exposed.", cites: ["E1"] }] };
    const first = reviewDraft(draft(change), pack, context);
    const flag = first.flags.find((f) => f.kind === "not_in_evidence");
    expect(flag).toBeDefined();
    expect(first.blocking).toBe(1);

    const again = reviewDraft(draft(change), pack, { ...context, checked: new Set([flagKey(flag!)]) });
    expect(again.blocking).toBe(0);
    expect(again.checked).toEqual([flag]);
    expect(again.flags.some((f) => f.kind === "not_in_evidence")).toBe(false);
  });
});

describe("flag kinds", () => {
  it("lists every kind once, and every kind but advice blocks", () => {
    expect(new Set(FLAG_KINDS).size).toBe(FLAG_KINDS.length);
    expect(FLAG_KINDS.filter(isBlocking)).toEqual(BLOCKING_FLAG_KINDS);
    expect(FLAG_KINDS.filter((k) => !isBlocking(k))).toEqual(["advice"]);
  });
});

describe("reviewCited", () => {
  const context: ReviewContext = { knownCves: new Set(), allowedCwe: new Set(), targets: [] };

  it("holds a summary's sentences to the description rules: cite, and state only what the cited entry shows", () => {
    const sentences = [
      { text: "The server still announces Apache/2.4.49.", cites: ["E2"] },
      { text: "Port 22/tcp now runs OpenSSH 9.6p1.", cites: ["E1"] },
      { text: "Nothing else stands out.", cites: [] },
      { text: "It is affected by CVE-2021-99999.", cites: ["E9"] },
    ];
    const review = reviewCited(sentences, "summary", pack, context);
    expect(review.flags).toEqual([
      { field: "summary", index: 1, kind: "not_in_evidence", detail: "9.6p1" },
      { field: "summary", index: 2, kind: "no_citation" },
      { field: "summary", index: 3, kind: "unknown_label", detail: "E9" },
      { field: "summary", index: 3, kind: "unknown_cve", detail: "CVE-2021-99999" },
    ]);
    expect(review.blocking).toBe(4);
  });

  it("holds note sentences to the description rules: cite, and state only what the cited entry shows", () => {
    const sentences = [
      { text: "The server still announces Apache/2.4.49.", cites: ["E2"] },
      { text: "Port 22/tcp now runs OpenSSH 9.6p1.", cites: ["E1"] },
      { text: "Nothing else changed.", cites: [] },
      { text: "It is no longer affected by CVE-2021-41773.", cites: ["E9"] },
    ];
    const review = reviewCited(sentences, "note", pack, context);
    expect(review.flags).toEqual([
      { field: "note", index: 1, kind: "not_in_evidence", detail: "9.6p1" },
      { field: "note", index: 2, kind: "no_citation" },
      { field: "note", index: 3, kind: "unknown_label", detail: "E9" },
      { field: "note", index: 3, kind: "unknown_cve", detail: "CVE-2021-41773" },
    ]);
    expect(review.blocking).toBe(4);
  });

  it("leaves out flags the tester marked as checked", () => {
    const sentences = [{ text: "Nothing else changed.", cites: [] }];
    const checked = new Set([flagKey({ field: "note", index: 0, kind: "no_citation" })]);
    expect(reviewCited(sentences, "note", pack, { ...context, checked })).toEqual({ flags: [], blocking: 0 });
  });
});
