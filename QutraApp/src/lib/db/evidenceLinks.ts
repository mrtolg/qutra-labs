import { removeEvidence, type LinkedRecords } from "@/domain/lab/evidenceLinks";
import { numbersAfterRemoval } from "@/domain/lab/evidenceNumbers";
import { getDb } from "./database";

/** The findings and evidence as they are now, for the link functions. */
export function linkedRecords(): LinkedRecords {
  return {
    findings: getDb().collection("findings").getAll(),
    evidence: getDb().collection("evidence").getAll(),
  };
}

/** Save what a link function changed. The evidence goes first: stopped in
    between, a finding still lists its evidence and never one not yet saved. */
export function saveLinks({ findings, evidence }: LinkedRecords): void {
  if (evidence.length > 0) getDb().collection("evidence").bulkPut(evidence);
  if (findings.length > 0) getDb().collection("findings").bulkPut(findings);
}

/** Delete one piece of evidence. The findings it supported let go of it, and
    the investigation's other evidence keeps its numbers. */
export function deleteEvidence(id: string, now: number): void {
  const evidence = getDb().collection("evidence");
  const engagements = getDb().collection("engagements");
  const engagement = engagements.get(evidence.get(id)?.engagementId ?? "");
  saveLinks({ findings: removeEvidence(linkedRecords(), id, now), evidence: [] });
  if (engagement) {
    const numbers = numbersAfterRemoval(engagement, evidence.getAll(), id);
    engagements.patch(engagement.id, { lastEvidenceNumber: numbers.lastEvidenceNumber });
    saveLinks({ findings: [], evidence: numbers.evidence });
  }
  evidence.remove(id);
}
