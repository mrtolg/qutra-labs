import type { LinkedRecords } from "@/domain/lab/evidenceLinks";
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
