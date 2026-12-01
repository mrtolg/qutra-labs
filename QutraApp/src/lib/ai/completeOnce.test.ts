import { describe, expect, it, vi } from "vitest";
import { AssistantBlockedError, AssistantTimeoutError, type LocalAssistantClient } from "@/lib/localAssistant/client";
import {
  COMPLETE_ONCE_ERROR_CODES,
  CompleteOnceError,
  createCompleteOnce,
  type CompleteOnceInput,
  type LocalModelSettings,
} from "./completeOnce";

type StreamChat = LocalAssistantClient["streamChat"];

const settings: LocalModelSettings = {
  localAssistantEnabled: true,
  ollamaModel: "qwen2.5:14b",
  ollamaContextTokens: 8192,
};

const input: CompleteOnceInput = { system: "rules", user: "evidence", schema: { type: "object" } };

function setup(streamChat: StreamChat, over: Partial<LocalModelSettings> = {}) {
  const spy = vi.fn(streamChat);
  let clock = 1_000;
  const complete = createCompleteOnce({
    client: { streamChat: spy as StreamChat },
    settings: () => ({ ...settings, ...over }),
    now: () => (clock += 250),
  });
  return { complete, spy };
}

const answering =
  (text: string, model = "qwen2.5:14b-q4"): StreamChat =>
  async (_config, _messages, options = {}) => {
    options.onBound?.({ endpoint: "http://127.0.0.1:5000", model });
    for (const piece of [text.slice(0, 3), text.slice(3)]) options.onToken?.(piece);
    return text;
  };

async function codeOf(promise: Promise<unknown>): Promise<string> {
  const caught = await promise.then(
    () => null,
    (error: unknown) => error,
  );
  expect(caught).toBeInstanceOf(CompleteOnceError);
  return (caught as CompleteOnceError).code;
}

describe("completeOnce", () => {
  it("runs one local turn with the schema, no tools, no internet, and no conversation", async () => {
    const { complete, spy } = setup(answering("{\"a\":1}"));
    const progress: number[] = [];
    const result = await complete({ ...input, onProgress: (chars) => progress.push(chars) });

    expect(result).toEqual({ text: "{\"a\":1}", model: "qwen2.5:14b-q4", durationMs: 250 });
    expect(progress).toEqual([3, 7]);
    const [config, messages, options] = spy.mock.calls[0];
    expect(config).toMatchObject({
      ollamaModel: "qwen2.5:14b",
      responseSchema: { type: "object" },
      agentToolsEnabled: false,
      autoApproveReads: false,
      webAccess: false,
    });
    expect(config.maxTokens).toBeGreaterThan(0);
    expect(messages).toEqual([
      { role: "system", content: "rules" },
      { role: "user", content: "evidence" },
    ]);
    expect(options?.requestId).toBeUndefined();
  });

  it("refuses before calling anything when the local assistant is off", async () => {
    const { complete, spy } = setup(answering("{}"), { localAssistantEnabled: false });
    expect(await codeOf(complete(input))).toBe("disabled");
    expect(spy).not.toHaveBeenCalled();
  });

  it.each<[string, string]>([
    ["busy", "busy"],
    ["context_exceeded", "context_exceeded"],
    ["engine_missing", "engine_not_ready"],
    ["model_missing", "engine_not_ready"],
    ["model_needs_prepare", "engine_not_ready"],
    ["offline", "engine_not_ready"],
    ["unavailable", "engine_not_ready"],
    ["response_schema_too_large", "failed"],
    ["http_500", "failed"],
  ])("maps a refused start (%s) to %s", async (reason, code) => {
    const { complete } = setup(async () => {
      throw new AssistantBlockedError(reason);
    });
    expect(await codeOf(complete(input))).toBe(code);
  });

  it("maps an error that ends the turn after it started", async () => {
    const { complete } = setup(async (_c, _m, options = {}) => {
      options.onToken?.("{\"ti");
      options.onError?.(new AssistantBlockedError("context_exceeded"));
      return "{\"ti";
    });
    expect(await codeOf(complete(input))).toBe("context_exceeded");
  });

  it("maps every deadline to timeout", async () => {
    const { complete } = setup(async () => {
      throw new AssistantTimeoutError("timeout_first_token");
    });
    expect(await codeOf(complete(input))).toBe("timeout");
  });

  it("reports a cancel as cancelled, not as an empty answer", async () => {
    const controller = new AbortController();
    const { complete } = setup(async () => {
      controller.abort();
      return "";
    });
    expect(await codeOf(complete({ ...input, signal: controller.signal }))).toBe("cancelled");

    const before = new AbortController();
    before.abort();
    const idle = setup(answering("{}"));
    expect(await codeOf(idle.complete({ ...input, signal: before.signal }))).toBe("cancelled");
    expect(idle.spy).not.toHaveBeenCalled();
  });

  it("reports an empty answer", async () => {
    const { complete } = setup(async () => "  ");
    expect(await codeOf(complete(input))).toBe("empty_answer");
  });

  it("lists its error codes", () => {
    expect(COMPLETE_ONCE_ERROR_CODES).toEqual([
      "disabled",
      "engine_not_ready",
      "busy",
      "context_exceeded",
      "timeout",
      "cancelled",
      "empty_answer",
      "failed",
    ]);
  });
});

describe("the test fixture", () => {
  it("answers in place of the engine when present", async () => {
    const spy = vi.fn(answering("{}"));
    const fixture = vi.fn(async (asked: CompleteOnceInput) => `{"echo":"${asked.user}"}`);
    const complete = createCompleteOnce({
      client: { streamChat: spy as StreamChat },
      settings: () => settings,
      fixture: () => fixture,
    });
    await expect(complete(input)).resolves.toMatchObject({ text: "{\"echo\":\"evidence\"}", model: "fixture" });
    expect(spy).not.toHaveBeenCalled();
  });

  it("can stand for a failure", async () => {
    const complete = createCompleteOnce({
      client: { streamChat: vi.fn() as unknown as StreamChat },
      settings: () => settings,
      fixture: () => () => ({ error: "busy" }),
    });
    expect(await codeOf(complete(input))).toBe("busy");
  });
});
