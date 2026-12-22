/* The document set the budget is measured with: 40 investigations, 200
   findings, 2,000 evidence rows. Half of the findings and evidence belong to
   the first investigation, so one list is long; the rest is spread out. */

export const LOAD = { engagements: 40, findings: 200, evidence: 2000 };

const AT = 1_760_000_000_000;
const SEVERITIES = ["critical", "high", "medium", "low", "info"];
const TEXT =
  "The service answers with a certificate chain that ends in an expired root and accepts protocol versions that were withdrawn. ";

const id = (kind, n) => `perf-${kind}-${String(n).padStart(4, "0")}`;
/** The first half belongs to investigation 0, the others in turn. */
const owner = (n, total) => id("eng", n < total / 2 ? 0 : 1 + (n % (LOAD.engagements - 1)));

export function documents() {
  const stamp = (n) => ({ demo: false, createdAt: AT + n, updatedAt: AT + n });
  const range = (length, make) => Array.from({ length }, (_, n) => make(n));
  return {
    engagements: range(LOAD.engagements, (n) => ({
      id: id("eng", n),
      title: `Investigation ${n}`,
      purpose: "personal_webapp_review",
      kind: "web",
      status: "active",
      scopeId: id("scope", n),
      ...stamp(n === 0 ? 100_000 : n),
    })),
    authorizationScopes: range(LOAD.engagements, (n) => ({
      id: id("scope", n),
      engagementId: id("eng", n),
      allowedTargets: [`10.0.${n}.0/24`],
      testerAck: true,
      revision: 1,
      ...stamp(n),
    })),
    targets: range(LOAD.engagements * 3, (n) => ({
      id: id("target", n),
      engagementId: id("eng", n % LOAD.engagements),
      raw: `10.0.${n % LOAD.engagements}.${n}`,
      normalized: `10.0.${n % LOAD.engagements}.${n}`,
      kind: "ip",
      scopeState: "in_scope",
      ...stamp(n),
    })),
    findings: range(LOAD.findings, (n) => ({
      id: id("finding", n),
      engagementId: owner(n, LOAD.findings),
      title: `Finding ${n}: outdated transport settings`,
      description: TEXT.repeat(4),
      severity: SEVERITIES[n % 5],
      status: "new",
      affectedTargets: [`10.0.0.${n}`],
      sourceTool: "nmap",
      fingerprint: `perf-${n}`,
      firstSeen: AT,
      lastSeen: AT + n,
      remediation: TEXT.repeat(2),
      evidenceIds: [id("evidence", n)],
      ...stamp(n),
    })),
    evidence: range(LOAD.evidence, (n) => ({
      id: id("evidence", n),
      engagementId: owner(n, LOAD.evidence),
      ...(n < LOAD.findings / 2 ? { findingId: id("finding", n) } : {}),
      kind: "output",
      title: `nmap -sV 10.0.0.${n}`,
      content: TEXT.repeat(8),
      sha256: "0".repeat(64),
      capturedAt: AT + n,
      source: `run:perf-${n} (stdout)`,
      demo: false,
      createdAt: AT + n,
    })),
  };
}

/** Preferences of a user past the first-run pages, assistant off. */
export const PREFERENCES = { onboardingDone: true, locale: "en" };

/** `storage_apply_writes` payload for a set of collections. */
export function asWrites(collections) {
  return Object.entries(collections).map(([collection, rows]) => ({
    kind: "replaceCollection",
    collection,
    records: rows.map((row) => ({ id: row.id, data: JSON.stringify(row) })),
  }));
}
