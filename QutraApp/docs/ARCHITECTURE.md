# Architecture

Qutra Labs is a Windows desktop app for authorised security reviews. One
investigation holds the scope you may test, its targets and files, the tool
runs, the evidence, the findings and the report. It is a Tauri 2 app: a React 19
/ TypeScript interface in a WebView2 window, and a Rust core that does every
operation that touches the machine, the network or a secret.

## Layers

```
React UI            src/app, src/features, src/components
  │                 routes, screens, zustand UI state, document-store hooks
Typed client        src/lib/bridge (DesktopBridge), src/lib/*.ts invoke wrappers
  │                 typed functions over Rust commands and events
════════════════════ Tauri IPC: the trust boundary ════════════════════
Rust commands       src-tauri/src/lib.rs (generate_handler!, ~100 commands)
  │                 every payload validated before it reaches the OS
Core services       consent, tool supervisor, scope check, net_guard,
  │                 external tools, analysis, assistant broker, local engine,
  │                 cloud AI with masking, terminal, GitHub broker
Storage             SQLite document store (storage_writes.rs)
                    Rust-owned JSON ledgers under <app data>\lab\
                    Windows Credential Manager for secrets (keyring)
```

**React UI.** One top bar (Home, Investigations, Tools, Qutra, Terminal) with a
second row for the current area's sections. Screens are lazy routes on a hash
router. Data comes from an in-memory mirror of the document store through
`useSyncExternalStore` hooks (`src/lib/db/database.ts`); pure logic lives in
`src/domain`.

**Typed client.** `DesktopBridge` (`src/lib/bridge/types.ts`) covers window,
clipboard, opener, terminal and secure-store calls, with a deterministic
`BrowserBridge` that reports every native capability as simulated. The newer
areas (analysis, external tools, investigation files, cloud AI, local engine,
built-in tools) each have one module in `src/lib` that wraps `invoke` with typed
requests and replies; Rust answers with stable error codes.

**Rust commands and core services** (`src-tauri/src`):

- **Consent** (`consent.rs`, `consent_grant.rs`). Private Lab consent is stored
  by Rust, is fail-closed when missing or unreadable, and is checked by every
  tool command. Turning it on needs a native Windows dialog whose text Rust
  owns; the renderer can only ask. Revoking stops every active run.
- **Tool registry and supervisor** (`tool_registry.rs`, `tool_supervisor.rs`).
  A tool is registered by path, SHA-256 and Authenticode state, and is re-hashed
  before each run or launch; a changed file needs trust renewed. Runs take an
  argument vector, never a shell string, and run in a Windows Job Object with a
  timeout, an output cap, a concurrency limit, cancellation and an emergency
  stop. The ledger of runs is a Rust file, not a renderer record.
- **Scope check.** A run or built-in network tool against a target carries the
  page's scope decision (`ScopeAttestation`). Rust checks it again: it must
  allow this exact target (for a run, the target must appear in the argument
  list), name a scope (built-in tools accept a literal local host without one),
  and be under five minutes old. The allow and exclude lists are evaluated in
  `src/domain/lab/scope.ts`; Rust binds that decision to the run, it does not
  re-derive it.
- **net_guard** (`net_guard.rs`). Every request whose destination a user, a
  page or a remote answer chose (built-in network tools, web access for the
  assistant, tool logos) resolves the name once, drops non-public addresses,
  connects only to the checked address and repeats the check on every redirect.
- **Investigation files and external tools** (`investigation_files.rs`,
  `external_tools/`, `analysis/`). An added file is copied into the
  investigation folder, hashed, typed by its first bytes and made read-only.
  Built-in analyzers and external tools (capinfos, ExifTool, YARA) read only
  that copy, after its SHA-256 is checked again. Rust owns the table of tools
  and their argument lists; the page names a tool and a file by id.
- **Assistant broker** (`assistant/`). One turn at a time, with deadlines and
  real cancellation. The model may propose only three tools (`terminal_run`,
  `launch_tool`, `read_context`); side effects need the user's approval on an
  inline card and pass a dispatch gate that re-checks consent at the moment
  they run.
- **Local engine** (`local_engine/`). A pinned llama.cpp `llama-server`,
  hash-checked before every start, run on 127.0.0.1 on a port Rust picks, with a
  per-start key, inside a Job Object, and stopped when idle.
- **Cloud AI** (`ai/`). Anthropic and OpenAI-compatible adapters. Rust reads the
  key from the credential store, masks secrets and the user's exclusions in the
  outgoing text (`ai/mask.rs`, `ai/exclusions.rs`), follows no redirects, and
  reports where each answer went and how much was sent.
- **Also:** an embedded ConPTY terminal (`terminal/`), a read-only GitHub broker
  (`github/`), engagement folders the app writes reports into
  (`engagement_folders.rs`) and launch receipts for GUI tools
  (`launch_receipts.rs`).

**Storage.** The document store is SQLite (`contextos.db` in the app data
folder), loaded into memory at boot by `storage_load` and written by
`storage_apply_writes`, one transaction per batch. Records are zod-validated on
read and write; TypeScript and SQL migrations share version numbers
(`src/lib/db/migrations.ts`, `src-tauri/migrations/`). Data the renderer must
not be able to forge (tool registry, runs, launch receipts, investigation files,
analysis runs, consent) is kept by Rust in its own files. API keys and the
GitHub token are in Windows Credential Manager only.

## The trust boundary

The webview is treated as untrusted: a bug or injected content in it must not
become an action on the machine. The main window's capability set
(`src-tauri/capabilities/default.json`) has no filesystem, shell, opener or SQL
permission, and the CSP allows scripts and connections only to the app itself
and Tauri IPC.

The renderer never:

- makes a network request of its own, or supplies the host, port or URL the
  assistant or the engine is reached on;
- reads an API key or token (there is no getter command);
- names the program a run starts: it names a registered installation by id,
  and Rust resolves and re-hashes the file (a working directory, if sent, must
  be the registered one);
- sends a file path to an external tool or analyzer (it names an investigation
  file by id), or a path to write to (Rust makes the folders it writes into);
- runs SQL, or opens or attaches a database file;
- turns Private Lab consent on without the native dialog;
- starts a run without a registered, re-verified installation and, for a
  network target, a fresh scope decision for that target.

What it is still trusted with is written down in
[ADR 0014](decisions/0014-private-lab-renderer-trust.md): with Private Lab on,
the embedded terminal carries the user's keystrokes to a shell, so a compromised
renderer has that shell.

## Where things live

| Path | Contents |
|---|---|
| `src/app` | Shell, top bar, router, command palette, shortcuts |
| `src/features` | One folder per screen: `lab` (investigations), `tools`, `assistant`, `terminal`, `settings`, … |
| `src/domain` | Pure logic and types: scope, findings, evidence, report, tool catalog |
| `src/lib` | Bridge, document store (`db/`), i18n, typed Rust command wrappers |
| `src-tauri/src` | Rust core; module names match the services above |
| `src-tauri/migrations` | SQL migrations, numbered with the TypeScript ones |
| `e2e` | Playwright tests against the browser build |

## Security decisions

- [0003 Security boundaries](decisions/0003-security-boundaries.md)
- [0005 Secure storage](decisions/0005-secure-storage.md)
- [0007 Private Lab](decisions/0007-private-lab.md) and
  [0014 what it still trusts the renderer with](decisions/0014-private-lab-renderer-trust.md)
- [0012 Agentic assistant](decisions/0012-agentic-assistant.md)
- [0015 Cloud AI providers and data egress](decisions/0015-cloud-ai-providers-and-data-egress.md)
- [0016 Bundled local engine](decisions/0016-local-engine.md)
- [0017 External tools on files](decisions/0017-external-tools-on-files.md)
- [0018 Web access](decisions/0018-web-access.md)
- [0021 Report model and Word document](decisions/0021-report-model-and-docx.md)
- [Threat model of the assistant boundary](security/2026-09-28-threat-model-assistant-boundary.md)
