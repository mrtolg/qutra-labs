/** The number a piece of evidence has in its investigation and in the report. */
export function EvidenceNumber({ value }: { value: number | undefined }) {
  return value ? <span className="rt-cite">E{value}</span> : null;
}
