import type { AuthorizationScope, TargetKind } from "../lab";

/* ============================================================
   Authorization scope enforcement (safety-critical, pure).

   A network/web tool run is only permitted when its target is
   authorized. Local files, loopback and private-network targets
   are the easiest to authorize; a public target requires an
   explicit matching allow entry. Excluded targets always lose.
   Every decision is deterministic and unit-tested; the native
   layer must not launch a run this module blocks.
   ============================================================ */

export type NetworkLocation =
  | "loopback"
  | "private"
  | "public"
  | "local"
  | "unknown";

export interface NormalizedTarget {
  raw: string;
  normalized: string;
  kind: TargetKind;
  location: NetworkLocation;
  /** Host portion used for matching (no scheme, no port). */
  host: string;
}

/** Four decimal octets. One with a leading zero is octal to most tools
    (`010.0.0.5` is 8.0.0.5), so it is left to `canonicalHost`. */
const IPV4 = /^(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})$/;

function isIpv4(s: string): boolean {
  const m = IPV4.exec(s);
  if (!m) return false;
  return m.slice(1).every((o) => Number(o) <= 255);
}

/** An address block, or a single address, as 128-bit numbers. An IPv4
    address takes its IPv4-mapped place (`::ffff:a.b.c.d`), so both ways of
    writing it are one address. */
interface AddressRange {
  first: bigint;
  last: bigint;
}

const IPV4_MAPPED = 0xffff_0000_0000n;

function parseAddress(text: string): { value: bigint; bits: 32 | 128 } | null {
  if (isIpv4(text)) {
    const value = text.split(".").reduce((acc, octet) => (acc << 8n) + BigInt(octet), 0n);
    return { value: IPV4_MAPPED + value, bits: 32 };
  }
  if (!text.includes(":")) return null;
  let canonical: string;
  try {
    // The URL parser checks an IPv6 address and writes it as hex groups.
    canonical = new URL(`http://[${text}]/`).hostname.slice(1, -1);
  } catch {
    return null;
  }
  const [head, tail] = canonical.split("::").map((part) => (part ? part.split(":") : []));
  const zeros = tail ? Array<string>(8 - head.length - tail.length).fill("0") : [];
  const value = [...head, ...zeros, ...(tail ?? [])].reduce(
    (acc, group) => (acc << 16n) + BigInt(`0x${group}`),
    0n,
  );
  return { value, bits: 128 };
}

/** An address, `address/prefix`, or an IPv4 span as nmap takes it
    (`10.0.0.1-50`, `10.0.0.1-10.0.0.50`); null for anything else. */
function parseRange(text: string): AddressRange | null {
  const span = /^((?:\d+\.){3})(\d+)-((?:\d+\.){3})?(\d+)$/.exec(text);
  if (span) {
    const first = parseAddress(span[1] + span[2]);
    const last = parseAddress((span[3] ?? span[1]) + span[4]);
    return first && last && first.value <= last.value
      ? { first: first.value, last: last.value }
      : null;
  }
  const [base, prefixText, ...rest] = text.split("/");
  if (rest.length > 0 || (prefixText !== undefined && !/^\d{1,3}$/.test(prefixText))) return null;
  const address = parseAddress(base);
  if (!address) return null;
  const prefix = prefixText === undefined ? address.bits : Number(prefixText);
  if (prefix > address.bits) return null;
  const size = 1n << BigInt(address.bits - prefix);
  const first = address.value - (address.value % size);
  return { first, last: first + size - 1n };
}

const contains = (outer: AddressRange, inner: AddressRange) =>
  outer.first <= inner.first && inner.last <= outer.last;
const overlaps = (a: AddressRange, b: AddressRange) => a.first <= b.last && b.first <= a.last;

function looksLikeFile(s: string): boolean {
  return (
    /^[a-zA-Z]:[\\/]/.test(s) || // C:\ or C:/
    s.startsWith("\\\\") || // UNC
    s.startsWith("/") ||
    s.startsWith("./") ||
    s.startsWith("../") ||
    s.startsWith("~") ||
    s.startsWith("file:")
  );
}

/** The machine a network path names (`\\host\share`, `//host/share`,
    `file://host/…`), or null for a path on this machine. A tool given such
    a path reaches that machine, so it is classified as that host. */
function networkPathHost(s: string): string | null {
  const m = /^(?:\\\\|\/\/|file:\/\/)([^\\/]*)/i.exec(s);
  if (!m) return null;
  const host = m[1].toLowerCase();
  // `\\?\C:\…` and `\\.\pipe\…` are this machine's device paths;
  // `file:///C:/…` names no host.
  const fileUrl = s.toLowerCase().startsWith("file:");
  if (host === "" || host === "?" || host === "." || (fileUrl && host === "localhost")) {
    return null;
  }
  return host;
}

/** An address or range that lies wholly inside one of these is loopback or
    private; `10.0.0.0/0` (every IPv4 address) does not. */
const LOCAL_BLOCKS: { range: AddressRange; location: "loopback" | "private" }[] = (
  [
    ["127.0.0.0/8", "loopback"],
    ["::1", "loopback"],
    ["10.0.0.0/8", "private"],
    ["172.16.0.0/12", "private"],
    ["192.168.0.0/16", "private"],
    ["169.254.0.0/16", "private"],
  ] as const
).map(([block, location]) => ({ range: parseRange(block)!, location }));

function classifyRange(range: AddressRange): NetworkLocation {
  return LOCAL_BLOCKS.find((block) => contains(block.range, range))?.location ?? "public";
}

function classifyHost(host: string): NetworkLocation {
  if (host === "localhost") return "loopback";
  const range = parseRange(host);
  // Unresolved hostname → treated as public (conservative: needs scope).
  return range ? classifyRange(range) : "public";
}

/** A host as the tools will read it: punycode for an international name, no
    trailing dot, no IPv6 brackets, and an IPv4 address written as one number
    or in octal as its four octets. One the URL parser refuses stays as it is. */
function canonicalHost(host: string): string {
  const bare = host.replace(/^\[(.*)\]$/, "$1");
  try {
    const { hostname } = new URL(`http://${bare.includes(":") ? `[${bare}]` : bare}/`);
    return hostname.replace(/^\[(.*)\]$/, "$1").replace(/\.$/, "");
  } catch {
    return bare.replace(/\.+$/, "");
  }
}

/** Extract the host from a URL/host[:port]/target string. */
function extractHost(s: string): string {
  let host = s;
  const scheme = host.indexOf("://");
  if (scheme >= 0) host = host.slice(scheme + 3);
  // strip path/query (a backslash is a slash in a URL)
  host = host.split(/[/?#\\]/)[0];
  // strip userinfo
  const at = host.lastIndexOf("@");
  if (at >= 0) host = host.slice(at + 1);
  // strip port; an IPv6 address has one only after its brackets
  if (host.startsWith("[")) host = host.replace(/\].*$/, "]");
  else if (!parseAddress(host)) host = host.split(":")[0];
  return canonicalHost(host);
}

/** Normalize and classify a raw target string. Never throws. */
export function normalizeTarget(raw: string): NormalizedTarget {
  const trimmed = raw.trim();
  const lower = trimmed.toLowerCase();

  if (looksLikeFile(trimmed)) {
    const remote = networkPathHost(trimmed);
    if (remote !== null) {
      const host = canonicalHost(remote);
      return { raw, normalized: trimmed, kind: "file", location: classifyHost(host), host };
    }
    return { raw, normalized: trimmed, kind: "file", location: "local", host: "" };
  }

  // CIDR, or a dashed span of addresses
  const cidrBase = /^([^/]+)\/\d{1,3}$/.exec(lower)?.[1] ?? /^([\d.]+)-[\d.]+$/.exec(lower)?.[1];
  if (cidrBase && parseAddress(cidrBase)) {
    const range = parseRange(lower);
    return range
      ? { raw, normalized: lower, kind: "cidr", location: classifyRange(range), host: cidrBase }
      : { raw, normalized: lower, kind: "unknown", location: "unknown", host: cidrBase };
  }

  const isUrl = lower.includes("://");
  const host = extractHost(lower);
  if (!host) return { raw, normalized: lower, kind: "unknown", location: "unknown", host };

  const kind = isUrl ? "url" : parseAddress(host) ? "ip" : "hostname";
  return { raw, normalized: lower, kind, location: classifyHost(host), host };
}

/** Whether one allow/exclude pattern matches a target. `ranges` says how two
    address ranges must relate: an allowed range has to contain the target,
    while an excluded one only has to touch it. */
function matches(
  t: NormalizedTarget,
  pattern: string,
  ranges: (pattern: AddressRange, target: AddressRange) => boolean,
): boolean {
  const p = pattern.trim().toLowerCase();
  if (!p) return false;
  if (t.normalized === p) return true;

  const targetRange = parseRange(t.kind === "cidr" ? t.normalized : t.host);
  if (targetRange) {
    const patternRange = parseRange(p) ?? parseRange(extractHost(p));
    return patternRange !== null && ranges(patternRange, targetRange);
  }

  // Wildcard domain: *.example.com
  if (p.startsWith("*.")) return t.host.endsWith(`.${extractHost(p.slice(2))}`);

  // Bare domain matches itself and any subdomain (example.com → app.example.com)
  const patternHost = extractHost(p);
  return patternHost !== "" && (t.host === patternHost || t.host.endsWith(`.${patternHost}`));
}

/** Does an allow pattern cover the whole target? */
export function targetMatchesPattern(t: NormalizedTarget, pattern: string): boolean {
  return matches(t, pattern, contains);
}

/** Does an exclusion reach any part of the target? */
function targetIsExcludedBy(t: NormalizedTarget, pattern: string): boolean {
  return matches(t, pattern, overlaps);
}

export type ScopeDecisionReason =
  | "allowed_local"
  | "allowed_in_scope"
  | "excluded"
  | "out_of_scope"
  | "scope_expired"
  | "outside_window"
  | "no_acknowledgment"
  | "no_scope";

export interface ScopeDecision {
  allowed: boolean;
  reason: ScopeDecisionReason;
  target: NormalizedTarget;
  scopeRevision?: number;
}

/**
 * Decide whether a target may be launched under a scope. Order:
 *   1. exclusion always blocks;
 *   2. scope must be acknowledged, unexpired and within its window;
 *   3. explicit allow match permits (even public);
 *   4. loopback/private/file are permitted without an explicit entry;
 *   5. everything else (notably public) is out of scope.
 */
export function evaluateTarget(
  raw: string,
  scope: AuthorizationScope | undefined,
  now: number = Date.now(),
): ScopeDecision {
  const target = normalizeTarget(raw);

  if (!scope) {
    // Without a scope, only inherently-local targets may run.
    if (target.location === "loopback" || target.location === "private" || target.location === "local") {
      return { allowed: true, reason: "allowed_local", target };
    }
    return { allowed: false, reason: "no_scope", target };
  }

  if (scope.excludedTargets.some((p) => targetIsExcludedBy(target, p))) {
    return { allowed: false, reason: "excluded", target, scopeRevision: scope.revision };
  }
  const closed = scopeClosedReason(scope, now);
  if (closed) {
    return { allowed: false, reason: closed, target, scopeRevision: scope.revision };
  }

  // Local targets (loopback/private/file) are the easiest to authorize and are
  // permitted once exclusion/expiry/window pass — an engagement-wide
  // acknowledgment is only required before reaching out to non-local targets.
  if (target.location === "loopback" || target.location === "private" || target.location === "local") {
    return { allowed: true, reason: "allowed_local", target, scopeRevision: scope.revision };
  }

  if (!scope.testerAck) {
    return { allowed: false, reason: "no_acknowledgment", target, scopeRevision: scope.revision };
  }

  if (scope.allowedTargets.some((p) => targetMatchesPattern(target, p))) {
    return { allowed: true, reason: "allowed_in_scope", target, scopeRevision: scope.revision };
  }

  return { allowed: false, reason: "out_of_scope", target, scopeRevision: scope.revision };
}

/** Why a scope admits no target at `now`, or null while it is open. */
function scopeClosedReason(
  scope: AuthorizationScope,
  now: number,
): "scope_expired" | "outside_window" | null {
  if (scope.expiresAt !== undefined && now > scope.expiresAt) return "scope_expired";
  if (
    (scope.windowStart !== undefined && now < scope.windowStart) ||
    (scope.windowEnd !== undefined && now > scope.windowEnd)
  ) {
    return "outside_window";
  }
  return null;
}

/* ---------- What a scope reaches (for the scope strip) ---------- */

export type ScopeReach =
  /** Nothing: there is no scope (the tool panel refuses before asking
      evaluateTarget), or it has expired or is outside its window. */
  | { kind: "none"; reason: "no_scope" | "scope_expired" | "outside_window" }
  /** Local and private addresses only; `unconfirmed` are the listed targets
      that wait for the tester's acknowledgment. */
  | { kind: "local"; unconfirmed: string[] }
  /** The listed targets, plus local and private addresses. */
  | { kind: "listed"; allowed: string[] };

/**
 * What tools that need a scope may reach under it now, by evaluateTarget's
 * own rules, so the scope strip never claims more or less than the gate
 * does. Exclusions only narrow it and are left out.
 */
export function scopeReach(
  scope: AuthorizationScope | undefined,
  now: number = Date.now(),
): ScopeReach {
  if (!scope) return { kind: "none", reason: "no_scope" };
  const closed = scopeClosedReason(scope, now);
  if (closed) return { kind: "none", reason: closed };
  if (!scope.testerAck) return { kind: "local", unconfirmed: scope.allowedTargets };
  if (scope.allowedTargets.length === 0) return { kind: "local", unconfirmed: [] };
  return { kind: "listed", allowed: scope.allowedTargets };
}

/* ---------- Engagement-level scope status (for the Lab header) ---------- */

export type ScopeStatus =
  | "not_configured"
  | "acknowledgement_required"
  | "validated"
  | "target_out_of_scope";

export interface EngagementScopeStatus {
  status: ScopeStatus;
  /** How many recorded targets currently evaluate out of scope. */
  outOfScopeCount: number;
}

function isScopeConfigured(scope: AuthorizationScope | undefined): scope is AuthorizationScope {
  return (
    !!scope &&
    (scope.testerAck ||
      scope.allowedTargets.length > 0 ||
      scope.excludedTargets.length > 0 ||
      scope.authorizationRef.trim().length > 0)
  );
}

/**
 * Summarize the authorization posture of an engagement from its scope and the
 * targets recorded against it. Drives the persistent Lab context header and
 * gates whether tools may run.
 */
export function engagementScopeStatus(
  scope: AuthorizationScope | undefined,
  targets: { raw: string }[],
  now: number = Date.now(),
): EngagementScopeStatus {
  if (!isScopeConfigured(scope)) {
    return { status: "not_configured", outOfScopeCount: 0 };
  }
  const decisions = targets.map((t) => evaluateTarget(t.raw, scope, now));
  if (decisions.some((d) => d.reason === "no_acknowledgment")) {
    return { status: "acknowledgement_required", outOfScopeCount: 0 };
  }
  const outOfScopeCount = decisions.filter((d) => !d.allowed).length;
  if (outOfScopeCount > 0) {
    return { status: "target_out_of_scope", outOfScopeCount };
  }
  if (!scope.testerAck && targets.length === 0) {
    return { status: "acknowledgement_required", outOfScopeCount: 0 };
  }
  return { status: "validated", outOfScopeCount: 0 };
}
