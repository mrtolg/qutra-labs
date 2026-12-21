/* Hard facts: the parts of a sentence that can be checked against evidence
   by plain matching. An address, a port, a version, a path or a header name
   is either in the evidence or it is not; prose such as "the server
   discloses its version" carries none and is left to the tester.

   Extraction runs pattern by pattern, most specific first, and blanks out
   what each pattern took so a URL's host is not reported again as a host,
   or an address's octets as a version. */

export type FactKind =
  | "quoted"
  | "url"
  | "cve"
  | "email"
  | "ip"
  | "port"
  | "hash"
  | "path"
  | "header"
  | "host"
  | "version";

export interface Fact {
  kind: FactKind;
  /** As written in the sentence (CVE ids upper-cased). */
  value: string;
}

interface Found extends Fact {
  at: number;
}

type Collect = (match: RegExpExecArray) => Found[];

const TRAILING_PUNCTUATION = /[.,;:!?)\]}>]+$/;

function isIpv4(text: string): boolean {
  const octets = text.split(".");
  return octets.length === 4 && octets.every((o) => /^\d{1,3}$/.test(o) && Number(o) <= 255);
}

function isIpv6(text: string): boolean {
  const address = text.replace(/%\w+$/, "");
  if (!/[0-9a-f]/i.test(address)) return false;
  const halves = address.split("::");
  if (halves.length > 2) return false;
  const groups = halves.flatMap((half) => (half === "" ? [] : half.split(":")));
  if (!groups.every((g) => /^[0-9a-f]{1,4}$/i.test(g))) return false;
  return halves.length === 2 ? groups.length <= 7 : groups.length === 8;
}

const fact = (kind: FactKind, value: string, at: number): Found => ({ kind, value, at });

const portAfter = (match: RegExpExecArray, group: number): Found[] => {
  const port = match[group];
  return port ? [fact("port", port, match.index + match[0].lastIndexOf(`:${port}`) + 1)] : [];
};

/** Header names worth checking: the ones security findings talk about. A
    bare word such as "Server" is too common in prose to count. */
const HEADER =
  /(?<![\w-])(?:x-[a-z0-9]+(?:-[a-z0-9]+)+|strict-transport-security|content-security-policy(?:-report-only)?|access-control-allow-[a-z]+(?:-[a-z]+)*|set-cookie|referrer-policy|permissions-policy|cross-origin-(?:opener|embedder|resource)-policy|www-authenticate)(?![\w-])/gi;

/* A draft is written in the reader's language, so a port is recognised in
   each of the six: "ports 80 and 443", "puertos 80 y 443", and in Turkish
   the number first: "80 ve 443 numaralı portlar", "8080 portunda". A bare
   "997 ports" or "3 port" is a count. */
const PORT_LIST = String.raw`\d{1,5}(?:\s*(?:,|and|or|und|oder|et|ou|y|o|e|ve|veya)\s*\d{1,5})*`;
const PORTS_BEFORE = new RegExp(String.raw`(?<![\p{L}\p{N}_])(?:ports?|puertos?|port[ae])\s+${PORT_LIST}`, "giu");
const PORTS_AFTER = new RegExp(
  String.raw`(?<![\p{L}\p{N}_./-])(?:${PORT_LIST}\s+(?:numaralı|nolu)\s+port|(?=\d{2})${PORT_LIST}\s+port(?:u|lar))`,
  "giu",
);
const portNumbers: Collect = (m) =>
  [...m[0].matchAll(/\d{1,5}/g)].map((n) => fact("port", n[0], m.index + n.index));

const PATTERNS: [RegExp, Collect][] = [
  [/`([^`\n]+)`/g, (m) => [fact("quoted", m[1].trim(), m.index)]],
  [/["“”„«]([^"“”„«»\n]{1,120})["“”»]/g, (m) => [fact("quoted", m[1].trim(), m.index)]],
  [/(?<![\p{L}\p{N}])'([^'\n]{1,120})'(?![\p{L}\p{N}])/gu, (m) => [fact("quoted", m[1].trim(), m.index)]],
  [
    /\b[a-z][a-z0-9+.-]*:\/\/[^\s<>"'`]+/gi,
    (m) => [fact("url", m[0].replace(TRAILING_PUNCTUATION, ""), m.index)],
  ],
  [/\bCVE-\d{4}-\d{4,}\b/gi, (m) => [fact("cve", m[0].toUpperCase(), m.index)]],
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, (m) => [fact("email", m[0].replace(TRAILING_PUNCTUATION, ""), m.index)]],
  [
    /\[([0-9a-f:.%]+)\](?::(\d{1,5}))?/gi,
    (m) => (isIpv6(m[1]) ? [fact("ip", m[1], m.index + 1), ...portAfter(m, 2)] : []),
  ],
  [
    /(?<![\w:])(?:[0-9a-f]{0,4}:){2,7}[0-9a-f]{0,4}(?:\/\d{1,3})?(?![\w:])/gi,
    (m) => (isIpv6(m[0].replace(/\/\d+$/, "")) ? [fact("ip", m[0], m.index)] : []),
  ],
  [
    /(?<!\d|\d\.)(\d{1,3}(?:\.\d{1,3}){3})(\/\d{1,2})?(?::(\d{1,5}))?(?!\d|\.\d)/g,
    (m) => (isIpv4(m[1]) ? [fact("ip", m[1] + (m[2] ?? ""), m.index), ...portAfter(m, 3)] : []),
  ],
  [/\b(?:[a-f0-9]{128}|[a-f0-9]{64}|[a-f0-9]{40}|[a-f0-9]{32})\b/gi, (m) => [fact("hash", m[0], m.index)]],
  [/\b\d{1,5}\/(?:tcp|udp)\b/gi, (m) => [fact("port", m[0], m.index)]],
  [PORTS_BEFORE, portNumbers],
  [PORTS_AFTER, portNumbers],
  [/\b[a-z]:\\[^\s"'`<>|]+/gi, (m) => [fact("path", m[0].replace(TRAILING_PUNCTUATION, ""), m.index)]],
  [
    /(?<![\p{L}\p{N}_/.~-])\/(?:[\p{L}\p{N}._~%+-]+\/?)+/gu,
    (m) => {
      const path = m[0].replace(/[.,;:!?]+$/, "");
      return path.length > 1 ? [fact("path", path, m.index)] : [];
    },
  ],
  [HEADER, (m) => [fact("header", m[0], m.index)]],
  [
    /(?<![\p{L}\p{N}_@.-])((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9])(?::(\d{1,5}))?(?![\p{L}\p{N}_-]|\.[\p{L}\p{N}])/giu,
    (m) => [fact("host", m[1], m.index), ...portAfter(m, 2)],
  ],
  [
    /(?<![\d.])\d+(?:\.\d+){1,3}(?:[a-z]\d*|[-+~][0-9a-z.]*[0-9a-z])?(?!\d|\.\d)/gi,
    (m) => [fact("version", m[0], m.index)],
  ],
];

export function extractFacts(sentence: string): Fact[] {
  let rest = sentence;
  const found: Found[] = [];
  for (const [pattern, collect] of PATTERNS) {
    const taken: [number, number][] = [];
    for (const match of rest.matchAll(pattern)) {
      const facts = collect(match as RegExpExecArray);
      if (facts.length === 0) continue;
      found.push(...facts);
      taken.push([match.index, match.index + match[0].length]);
    }
    for (const [start, end] of taken) {
      rest = rest.slice(0, start) + " ".repeat(end - start) + rest.slice(end);
    }
  }
  const seen = new Set<string>();
  return found
    .sort((a, b) => a.at - b.at)
    .filter(({ kind, value }) => {
      const key = `${kind}:${value.toLowerCase()}`;
      if (!value || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map(({ kind, value }) => ({ kind, value }));
}

const WORD_CHAR = /[\p{L}\p{N}_]/u;
const DIGIT = /\d/;

const normalize = (text: string) => text.toLowerCase().replace(/\s+/g, " ");

/** Whether `needle` occurs in `haystack` as a whole token: "2.4.4" is not
    in "2.4.49", "10.0.5.1" is not in "10.0.5.12", "/admin" is not in
    "/administrator". Both are already normalized. */
function occursAsToken(needle: string, haystack: string): boolean {
  if (!needle) return false;
  const first = needle[0];
  const last = needle[needle.length - 1];
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + 1)) {
    const before = haystack[at - 1] ?? "";
    const after = haystack[at + needle.length] ?? "";
    const afterNext = haystack[at + needle.length + 1] ?? "";
    // A number may follow a letter ("TLSv1.2", "OpenSSH_8.2p1") but not
    // another digit or a dot; a word may not start mid-word.
    if (DIGIT.test(first)) {
      if (DIGIT.test(before) || before === ".") continue;
    } else if (WORD_CHAR.test(first) && WORD_CHAR.test(before)) continue;
    if (WORD_CHAR.test(last) && WORD_CHAR.test(after)) continue;
    if (DIGIT.test(last) && after === "." && DIGIT.test(afterNext)) continue;
    return true;
  }
  return false;
}

/** Whether a fact is stated in `text`, case and spacing aside. A port is
    matched by its number, so "443/tcp" is found in "port 443" and in
    "10.0.0.1:443". */
export function factOccursIn(fact: Fact, text: string): boolean {
  const haystack = normalize(text);
  if (fact.kind === "port") {
    const number = fact.value.match(/\d+/)?.[0] ?? "";
    return occursAsToken(number, haystack);
  }
  return occursAsToken(normalize(fact.value.trim()), haystack);
}
