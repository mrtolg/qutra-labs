import type { Engagement } from "@/domain/lab";
import type { AttentionItem, AttentionTone } from "@/features/lab/investigationFacts";

/** Everything that needs the user in one investigation. */
export interface AttentionRow {
  key: string;
  /** Undefined for items that belong to no investigation. */
  engagement: Engagement | undefined;
  /** The most urgent tone among the row's items. */
  tone: AttentionTone;
  items: AttentionItem[];
}

const RANK: Record<AttentionTone, number> = { danger: 0, warning: 1, info: 2 };

/**
 * One row per investigation, so two rows never read alike. Rows are ordered
 * by their most urgent item; items that name no investigation share one row.
 */
export function groupAttention(items: readonly AttentionItem[]): AttentionRow[] {
  const rows = new Map<string, AttentionRow>();
  for (const item of items) {
    const engagement = item.engagement;
    const key = engagement ? engagement.id : "none";
    const row = rows.get(key);
    if (row) {
      row.items.push(item);
      if (RANK[item.tone] < RANK[row.tone]) row.tone = item.tone;
    } else {
      rows.set(key, { key, engagement, tone: item.tone, items: [item] });
    }
  }
  return [...rows.values()].sort((a, b) => RANK[a.tone] - RANK[b.tone]);
}
