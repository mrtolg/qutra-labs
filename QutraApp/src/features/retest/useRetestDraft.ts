import { useCallback } from "react";
import { RetestDraftSchema, type RetestDraft } from "@/domain/findings";
import { getDb, useCollection } from "@/lib/db/database";
import { now } from "@/lib/time";

type Fields = Partial<Omit<RetestDraft, "id" | "at">>;

/** A retest, or a correction, until it is recorded: saved as it is typed,
    so closing the panel or the app loses none of it. `id` is the finding's,
    or for a correction the retest's. */
export function useRetestDraft(id: string) {
  const saved = useCollection("retestDrafts").find((row) => row.id === id);
  /** Merges into the draft as stored now: a running check and the tester both write. */
  const update = useCallback(
    (change: Fields | ((current: RetestDraft) => Fields)) => {
      const drafts = getDb().collection("retestDrafts");
      const current = drafts.get(id) ?? RetestDraftSchema.parse({ id, at: now() });
      drafts.put({ ...current, ...(typeof change === "function" ? change(current) : change) });
    },
    [id],
  );
  const clear = useCallback(() => {
    getDb().collection("retestDrafts").remove(id);
  }, [id]);
  return { saved, update, clear };
}

/** Whether the draft holds anything worth telling the tester about. */
export const hasContent = (draft: RetestDraft) =>
  Boolean(draft.outcome || draft.note.trim() || draft.evidenceText.trim() || draft.collected.length > 0 || Object.keys(draft.checks).length > 0);
