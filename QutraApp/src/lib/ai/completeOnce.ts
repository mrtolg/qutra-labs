import { getDb } from "@/lib/db/database";
import {
  AssistantBlockedError,
  AssistantTimeoutError,
  localAssistant,
  type LocalAssistantClient,
} from "@/lib/localAssistant/client";
import { isTauriRuntime } from "@/lib/runtime";

/* One question, one JSON answer, on the local engine. Unlike a chat turn it
   creates no conversation, offers no tools, reads no web page and returns
   only when the whole answer is in. The broker enforces the no-tools and
   no-web part for any turn that carries a schema; the flags below say the
   same so the request reads honestly. */

export const COMPLETE_ONCE_ERROR_CODES = [
  "disabled",
  "engine_not_ready",
  "busy",
  "context_exceeded",
  "timeout",
  "cancelled",
  "empty_answer",
  "failed",
] as const;
export type CompleteOnceErrorCode = (typeof COMPLETE_ONCE_ERROR_CODES)[number];

export class CompleteOnceError extends Error {
  constructor(
    readonly code: CompleteOnceErrorCode,
    /** The broker's own code, when there was one. */
    readonly engineCode?: string,
  ) {
    super(code);
    this.name = "CompleteOnceError";
  }
}

export interface CompleteOnceInput {
  system: string;
  user: string;
  /** JSON Schema for the answer. */
  schema: object;
  signal?: AbortSignal;
  /** Characters received so far. */
  onProgress?: (chars: number) => void;
  maxTokens?: number;
  temperature?: number;
}

export interface CompleteOnceResult {
  text: string;
  /** The model the engine bound the turn to. */
  model: string;
  durationMs: number;
}

export type CompleteOnce = (input: CompleteOnceInput) => Promise<CompleteOnceResult>;

export type LocalModelSettings = {
  localAssistantEnabled: boolean;
  ollamaModel: string;
  ollamaContextTokens: number;
};

/** A canned answer for tests: the JSON text, or the failure to stand for. */
export type CompleteOnceFixture = (
  input: CompleteOnceInput,
) => string | { error: CompleteOnceErrorCode } | Promise<string | { error: CompleteOnceErrorCode }>;

export interface CompleteOnceDeps {
  client: Pick<LocalAssistantClient, "streamChat">;
  settings: () => LocalModelSettings;
  now?: () => number;
  fixture?: () => CompleteOnceFixture | undefined;
}

/** A finding draft is well under this; it bounds a model that rambles. */
const DEFAULT_MAX_TOKENS = 2048;

/** Broker codes that mean the local model cannot answer until it is set up
    or started: the panel points to the model setup for these. */
const ENGINE_NOT_READY = new Set([
  "unavailable",
  "offline",
  "timeout_health",
  "model_missing",
  "model_cloud_backed",
  "invalid_model",
  "engine_missing",
  "engine_corrupt",
  "model_needs_prepare",
  "model_unsupported",
  "model_unreadable",
  "engine_start_failed",
  "engine_load_failed",
  "engine_out_of_memory",
  "engine_model_metadata",
  "engine_load_timeout",
  "engine_restarted",
]);

function codeFor(engineCode: string): CompleteOnceErrorCode {
  if (engineCode === "disabled" || engineCode === "busy" || engineCode === "context_exceeded") return engineCode;
  if (engineCode === "cancelled") return "cancelled";
  if (ENGINE_NOT_READY.has(engineCode)) return "engine_not_ready";
  if (engineCode.startsWith("timeout_")) return "timeout";
  return "failed";
}

async function fromFixture(fixture: CompleteOnceFixture, input: CompleteOnceInput, started: number, now: () => number) {
  if (input.signal?.aborted) throw new CompleteOnceError("cancelled");
  const answer = await fixture(input);
  if (typeof answer !== "string") throw new CompleteOnceError(answer.error);
  input.onProgress?.(answer.length);
  return { text: answer, model: "fixture", durationMs: now() - started };
}

export function createCompleteOnce(deps: CompleteOnceDeps): CompleteOnce {
  const now = deps.now ?? Date.now;
  return async (input) => {
    const started = now();
    const fixture = deps.fixture?.();
    if (fixture) return fromFixture(fixture, input, started, now);
    if (input.signal?.aborted) throw new CompleteOnceError("cancelled");

    const settings = deps.settings();
    if (!settings.localAssistantEnabled) throw new CompleteOnceError("disabled");

    let model = settings.ollamaModel;
    let received = 0;
    let endedWith: string | null = null;
    let text: string;
    try {
      text = await deps.client.streamChat(
        {
          localAssistantEnabled: true,
          ollamaModel: settings.ollamaModel,
          ollamaContextTokens: settings.ollamaContextTokens,
          autoApproveReads: false,
          agentToolsEnabled: false,
          webAccess: false,
          responseSchema: input.schema,
          maxTokens: input.maxTokens ?? DEFAULT_MAX_TOKENS,
          temperature: input.temperature,
        },
        [
          { role: "system", content: input.system },
          { role: "user", content: input.user },
        ],
        {
          signal: input.signal,
          onBound: (binding) => {
            model = binding.model;
          },
          onToken: (piece) => {
            received += piece.length;
            input.onProgress?.(received);
          },
          onError: (error) => {
            endedWith = error.reason;
          },
        },
      );
    } catch (caught) {
      if (caught instanceof AssistantBlockedError) throw new CompleteOnceError(codeFor(caught.reason), caught.reason);
      if (caught instanceof AssistantTimeoutError) throw new CompleteOnceError("timeout", caught.code);
      throw new CompleteOnceError("failed");
    }

    if (input.signal?.aborted) throw new CompleteOnceError("cancelled");
    if (endedWith !== null) throw new CompleteOnceError(codeFor(endedWith), endedWith);
    if (!text.trim()) throw new CompleteOnceError("empty_answer");
    return { text, model, durationMs: now() - started };
  };
}

declare global {
  interface Window {
    /** Dev builds only: answers a draft without a model, for the browser
        e2e harness. Never read in a production build. */
    __QUTRA_COMPLETE_ONCE__?: CompleteOnceFixture;
  }
}

function devFixture(): CompleteOnceFixture | undefined {
  if (!import.meta.env.DEV || typeof window === "undefined" || isTauriRuntime()) return undefined;
  return window.__QUTRA_COMPLETE_ONCE__;
}

/** The app's one-shot completion on the local engine. */
export const completeOnce: CompleteOnce = createCompleteOnce({
  client: localAssistant,
  settings: () => getDb().prefs.get(),
  fixture: devFixture,
});
