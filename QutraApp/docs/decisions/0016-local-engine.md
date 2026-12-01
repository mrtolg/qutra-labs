# ADR 0016 — A bundled llama.cpp engine for local answers

**Status:** accepted · 2026-10-10 · supersedes the Ollama transport of ADR 0010

## Context

Local answers used to come from an Ollama server the user installed and started
(ADR 0010). That had three problems:

- The app could not know what was listening on the Ollama ports. Any program on
  `127.0.0.1:11434` or `11435` received the conversation, and its replies about
  itself (including whether a model was cloud-backed) could not be checked.
- The user had to install, start and keep running a second program before the
  assistant worked at all.
- Ollama ran whether or not an answer was being generated.

Cloud connections (ADR 0015) are optional. A local engine is what keeps an
investigation on the machine, so it should cost nothing while idle and should
not depend on a third-party service the app cannot verify.

## Decision

1. **Qutra runs its own `llama-server`.** One official llama.cpp build is pinned
   in `src-tauri/src/local_engine/binary.rs`: release b11541, the Windows x64
   Vulkan package (runs on any GPU with a Vulkan driver, falls back to the CPU).
   Its URL, archive SHA-256 and the SHA-256 of each runtime file are constants.
2. **Downloaded on demand, verified every time.** Nothing is downloaded at app
   start. The build is fetched when the user picks a local model or turns the
   local assistant on. The download follows redirects only over HTTPS and only
   through GitHub's release hosts. The archive must match its hash before
   anything is unpacked, only the files the server needs are unpacked, and each
   must match its own hash before every start. A file that does not match is
   never run.
3. **Loopback, a fresh port and a key per start.** The server listens on
   127.0.0.1 on a free port Rust picks, and answers only requests that carry a
   random key made for that start. The key reaches the process through its
   environment, not its command line. Inherited `LLAMA_*` and `GGML_*`
   variables are removed; the renderer never chooses a path, flag or port.
4. **One process, tied to the app.** One engine runs at a time behind an async
   lock. It runs in a Windows Job Object that kills it when the app's handle
   closes, it is stopped on normal exit, and it stops after five idle minutes
   (`DEFAULT_IDLE` in `process.rs`).
5. **Models.** The engine runs `.gguf` files from the app's own models folder
   and reads Ollama's model store in place, read-only, so Ollama no longer has
   to run. A model whose header names an architecture the pinned build does not
   support is refused. An Ollama model whose vision layers share its file is
   offered a text-only copy in the app's folder, because upstream llama.cpp
   refuses such a file. Header parsing is bounded, since a model file is
   untrusted input.
6. **One HTTP client.** `src-tauri/src/assistant/engine_chat.rs` is the only
   code that speaks to the engine, through its OpenAI-compatible
   `/v1/chat/completions`. The origin and key come from the lease Rust holds for
   the turn; nothing accepts a host, port or URL from a preference, an IPC
   payload or model output. Redirects are not followed.

The agent rules of ADR 0012 (three tools, per-call approval, dispatch gate) are
unchanged and apply to local turns as before.

## Consequences

- The listener question of ADR 0010 is closed for the default local path: the
  app starts the process, knows its port and key, and verified its files.
- The app now ships a download-and-run path for a third-party binary. Its
  safety rests on the pinned hashes; updating the build means measuring and
  committing new ones.
- The pinned build decides which model architectures load. A newer model may
  need a newer build.
- A model in Ollama's store is used as it is. The app does not verify model
  files beyond their headers; a malicious model can still produce misleading
  text, which ADR 0012's approval card is there to catch.
- On a machine without a usable GPU, answers run on the CPU and are slow.
