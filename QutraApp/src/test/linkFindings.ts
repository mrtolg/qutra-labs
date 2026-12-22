import type { Evidence, Finding } from "@/domain/findings";

/** The findings, each listing the evidence rows that name it, so a fixture
    states a link once. A finding that lists its own evidence is left alone. */
export function linkFindings(findings: readonly Finding[], evidence: readonly Evidence[]): Finding[] {
  return findings.map((finding) =>
    finding.evidenceIds.length > 0
      ? finding
      : { ...finding, evidenceIds: evidence.filter((item) => item.findingId === finding.id).map((item) => item.id) },
  );
}
