# ADR 0010 — Local assistant on a loopback Ollama endpoint

**Status:** accepted · 2026-07-28 · amended 2026-07-29, 2026-09-29, 2026-09-30 ·
**superseded:** the Ollama transport by [ADR 0016](0016-local-engine.md), the
"no actions" rule by [ADR 0012](0012-agentic-assistant.md)

This ADR is kept as the record of how the local assistant's boundary was drawn.
The rules that still hold are listed at the end.

## Original decision (2026-07-28)

The first local assistant talked to an Ollama server on loopback.

1. **Opt-in, then loopback, then port.** Every request checked, in order: the
   assistant is enabled; the base URL is loopback; the port is the isolated lab
   port 11435, not Ollama's default 11434. The first failure stopped the request.
   The rules lived in a pure domain function that ran before every request, so
   they were unit-tested apart from the network code.
2. **No actions.** The model could not run anything: no shell, no files, no
   tool calling. A types-only `PermissionGate` sketch recorded the intent and was
   imported by nothing.
3. **No model catalog.** The installed model list came only from the server.
   The app never pulled a model, and a missing model was reported as such
   instead of silently falling back to another one.

The first version sent requests from a TypeScript client and widened the CSP's
`connect-src` to the loopback origin. A test caught that the CSP lives in two
places (`tauri.conf.json` and the `<meta>` in `index.html`) and must match.

## Amendment 2026-07-29: transport moved to Rust

The request path moved into a Rust broker (`src-tauri/src/assistant/`): a fixed
endpoint with no API that takes a host, port or URL, proxies disabled,
single-flight turns, real cancellation, deadlines in Rust (health 5 s, first
token 30 s, total 5 min), stable error codes and a metadata-only audit log. The
renderer talks to it over IPC and events, and the CSP was narrowed back to
`'self'` and IPC: the webview cannot reach the model server at all.

The same day the assistant gained an optional read-only project context: name,
purpose, local path and resource titles, bounded per field and in total, shown
before sending and never written into the transcript. File contents were not
read.

## Amendment 2026-09-29: a closed two-port set

The endpoint became a closed set of two origins, `127.0.0.1:11434` and
`127.0.0.1:11435`, chosen in Rust and bound to each turn. Redirects were
disabled, and models that Ollama reports as cloud-backed were refused. Accepting
11434 meant the "isolated lab" claim no longer held: whatever answers on the
default port receives the conversation.

## Amendment 2026-09-30: the listener is not trusted

A security review showed the cloud-backed refusal relied on the listener's own
answer, and that any local process on either port receives prompts, history and
context. The UI stopped saying "no data leaves this computer" and instead said
which address and model each turn went to, and that the app cannot verify the
program listening there. That residual risk was accepted until the app could run
its own engine, which ADR 0016 does.

## What still holds

- The renderer has no HTTP path to a model; every request is made in Rust, to a
  destination Rust chooses.
- The CSP stays closed to model servers.
- The app never downloads a model on its own and never substitutes one model
  for another.
- Each turn shows where it went.
