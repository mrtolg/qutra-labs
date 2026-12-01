import { useCallback, useEffect, useRef, useState } from "react";
import type { Evidence } from "@/domain/findings";
import { draftFinding, DraftingError, type DraftFindingResult, type DraftingErrorCode } from "@/domain/drafting";
import { completeOnce, CompleteOnceError, type CompleteOnceErrorCode } from "@/lib/ai/completeOnce";

export type DraftErrorCode = CompleteOnceErrorCode | DraftingErrorCode;

export type DraftRun =
  | { phase: "running"; startedAt: number; chars: number; count: number }
  | { phase: "failed"; code: DraftErrorCode }
  | { phase: "ready"; result: DraftFindingResult };

export interface DraftRunContext {
  language: string;
  targets: readonly string[];
  knownCves: ReadonlySet<string>;
}

function codeOf(caught: unknown): DraftErrorCode {
  if (caught instanceof CompleteOnceError || caught instanceof DraftingError) return caught.code;
  return "failed";
}

/** One draft at a time. Cancelling answers at once: whatever the engine
    sends after that is dropped, as is the answer to a draft since replaced. */
export function useDraftRun() {
  const [run, setRun] = useState<DraftRun | null>(null);
  const live = useRef<{ id: number; controller: AbortController } | null>(null);
  const nextId = useRef(0);

  const start = useCallback(
    (evidence: Evidence[], ctx: DraftRunContext, includeSensitive: boolean) => {
      live.current?.controller.abort();
      const id = (nextId.current += 1);
      const controller = new AbortController();
      live.current = { id, controller };
      const isLive = () => live.current?.id === id;
      setRun({ phase: "running", startedAt: Date.now(), chars: 0, count: evidence.length });
      draftFinding(
        evidence,
        {
          complete: completeOnce,
          language: ctx.language,
          targets: ctx.targets,
          knownCves: ctx.knownCves,
          includeSensitive,
          onProgress: (chars) => {
            if (isLive()) setRun((current) => (current?.phase === "running" ? { ...current, chars } : current));
          },
        },
        controller.signal,
      ).then(
        (result) => {
          if (!isLive()) return;
          live.current = null;
          setRun({ phase: "ready", result });
        },
        (caught: unknown) => {
          if (!isLive()) return;
          live.current = null;
          setRun({ phase: "failed", code: codeOf(caught) });
        },
      );
    },
    [],
  );

  const cancel = useCallback(() => {
    if (!live.current) return;
    live.current.controller.abort();
    live.current = null;
    setRun({ phase: "failed", code: "cancelled" });
  }, []);

  // A draft still running when the panel closes is stopped.
  useEffect(
    () => () => {
      live.current?.controller.abort();
      live.current = null;
    },
    [],
  );

  return { run, start, cancel };
}
