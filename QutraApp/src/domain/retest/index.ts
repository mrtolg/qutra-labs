export {
  diffLines,
  foldUnchanged,
  MAX_DIFF_CELLS,
  splitLines,
  volatilePatterns,
  type DiffLine,
  type DiffOp,
  type LineDiff,
  type ShownLine,
  type VolatileLabels,
} from "./diff";
export {
  buildNotePrompt,
  draftRetestNote,
  NOTE_MAX_SENTENCES,
  NOTE_MIN_SENTENCES,
  notePack,
  noteText,
  parseNote,
  type NoteDraft,
  type NoteDraftContext,
} from "./note";
export { applyRetestOutcome, correctRetestOutcome, statusAfterCorrection, statusAfterRetest } from "./outcome";
export {
  beforeIds,
  planRetest,
  replayKey,
  replayOf,
  type FileRunFacts,
  type NotReplayableReason,
  type PlannedCheck,
  type Replay,
  type ReplayVerdict,
  type RetestPlan,
} from "./replay";
export { latestRetest, retestResults, type RetestEvidenceRef, type RetestResult } from "./results";
export { checkStateFor, retestEvidenceTitle } from "./evidence";
