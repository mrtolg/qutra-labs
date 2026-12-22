# ADR 0022 — A performance budget, and what was not worth doing

**Status:** accepted · 2026-12-22

## Context

The question was how light the app can run. It was measured before anything was changed: a release build under its own identifier (`scripts/perf/`), on a 16-core laptop that was busy with other builds. Sizes, counts, memory and CPU time hold on such a machine. Times do not, so they are medians with their range, and the start times below need a quiet machine before they mean anything.

The test data is 40 investigations, 200 findings and 2,000 pieces of evidence, half of them in one investigation.

| What | Measured before | Where it goes |
|---|---|---|
| Exe | 17.57 MB | our code 1.2 MB, Tauri with its window layer 1.3 MB, SQLite 0.9 MB, tokio and TLS 0.9 MB, unwinding code 1.0 MB, the rest spread thin |
| Frontend | 3.3 MB, 1.07 MB gzip | a third is the six languages; English and one other are loaded |
| Entry bundle | 190.5 KB gzip | React, the router and zod are about 70% |
| Our process, idle | 9.6 MB private, 0 CPU, 0 bytes written | |
| WebView2, idle | 270–290 MB private, 96–112 MB private working set, 0.1–0.6% of one core | more than half of the private memory is its GPU process |
| Start | window 0.3–0.5 s, useful paint 4.2–5.0 s (1.6–9.1 s) | WebView2 starting. The page's own long tasks are 52–68 ms, and 2,000 records add nothing measurable |
| Open a list of 1,000 pieces of evidence | 174 ms (155–238), 11,254 elements | rendering the table |
| Every other view, filter and save | 8–63 ms | |
| One edit among 2,000 records | 5,950 KB written | the whole collection was deleted and inserted again |
| Local engine with `qwen2.5:7b` | 4.8 GB of video memory, 5.0 GB committed | loading began at launch, before any question |

The app was already light. Three things were not: unused plugin code in the exe, the disk cost of an edit, and the engine's early start.

## Budget

| What | Budget | Now | Checked by |
|---|---|---|---|
| Entry bundle, gzip | 200 KB | 190.5 KB | `npm run bundle:check`, in every build |
| Exe | 16.9 MB | 16.13 MB | `size.mjs --check`, in the release workflow |
| NSIS installer | 5.9 MB | about 5.5 MB, estimated by compressing the exe | the same |
| Our process, idle on any page | 15 MB private, no writes | 9–10 MB, none | `measure.mjs idle`, per release |
| WebView2, idle | 350 MB private, 150 MB private working set | 220–290 MB, 104–125 MB | the same |
| CPU, idle for two minutes | 2% of one core on Home and in an investigation | 0.05–1.9% | the same |
| Any view with the test data | 300 ms | 220 ms or less | `measure.mjs load`, per release |
| One edit among 2,000 records | 100 KB written | 4 KB | `measure.mjs load`; a Rust test pins that only changed rows are written |
| Page's own long tasks at start | 150 ms | 52–78 ms | `measure.mjs start`, per release |
| Process start to useful paint, warm | 2.5 s on a quiet machine | 1.8 s (1.0–2.5 s) in a less busy hour; still to be taken on one | the same |
| Engine after its idle time | no process left | none | `measure.mjs model` |

Sizes are in decimal megabytes for the exe and installer. A change that breaks a line either gets smaller or changes this table and says why.

## Decision

1. **Plugin commands the window may not call are not compiled in** (`removeUnusedCommands`). The capability file already refused them. The exe loses 1.44 MB (8%), and file system, SQL and window commands are no longer there to be reached.
2. **An edit writes the rows it changed.** The page still sends the whole collection. `storage_writes.rs` compares it with what is stored, inside the same transaction, and touches only the difference. A list whose order changed is written anew. One edit went from 5,950 KB to 4 KB and from 496 ms to 100 ms. The comparison is made against the database, not against a copy the page keeps, so a failed write can never leave the two out of step.
3. **The budget above is a release step** (`docs/RELEASE_CHECKLIST.md`).

## Left for the owner of the part

In order of what the user would notice:

1. **Start the engine on the first question, not at launch** (`useEngineAutopilot.ts`). With the assistant on and a local model chosen, every launch loads the model, and it stays for five minutes without a question. That is 4.8 GB of video memory. ADR 0016 says the engine costs nothing while idle, and the chat already starts it on demand. The price is that the first answer waits for the load, which took more than 10 s here. Starting when the conversation page opens would hide most of that. This changes what the user sees, so it is a product decision.
2. **Rest while minimised.** WebView2 does not notice that the window is minimised: with the terminal page open it kept waking 87 times a second and used 0.9% of a core. Hiding the page (`Webview::hide`) cut that to 4 wake-ups and 0.03%, but in repeated trials the page stayed hidden after the window came back, which is a blank window. It was not kept. The cheap half is in the terminal page: stop the one-second clock and the blinking caret when the page is not the one shown.
3. **Long evidence lists.** Beyond about 2,000 rows in one investigation, draw only the visible ones. Two loops in the table (`selected.includes`, `findings.find` per row) grow with the square of the list and are worth replacing sooner.
4. **The context panel in its own chunk.** It opens on demand but is in the entry bundle with the session and snapshot dialogs: by estimate 10 KB gzip, as much as the budget still has free.

## What was rejected

- **`panic = "abort"`.** It would drop about 1 MB of unwinding code. A broken file would then end the app: the analyzers rely on `catch_unwind` to fail one run only.
- **A lazily loaded document store.** Reading, parsing and validating 2,000 records takes about 30 ms at start. The rewrite would touch every screen.
- **Removing the hidden project, file, GitHub and session code to save weight.** Its pages are no longer in the bundle; what remains is about 14 KB of the entry, minified. There are good reasons to delete it, but size is not one.
- **Further tuning of the release profile.** Link-time optimisation, one codegen unit, size optimisation and stripping are already on.
- **Chasing duplicate crates.** They come from the plugins. The one that is ours, `windows` 0.58, costs build time and almost no size.
- **Splitting the terminal, languages or report code further.** They are already loaded on demand.
- **A shorter idle time for the engine.** Five minutes is right between questions; the waste is the start nobody asked for.
- **WebView2 browser flags and its low-memory mode.** Flags are unsupported by Microsoft for shipped apps. The low-memory mode needs a direct dependency and the same minimise signal that failed above.

## Consequences

- The perf copy has its own data folder, but it reads the same keys in Windows Credential Manager. The scripts refuse to start it beside another copy of the app.
- `updated_at` in `records` now says when a row was added to its list, not when the list was last saved. It is only used for the order.
- A command added to a capability later is compiled in by itself; nobody has to maintain a second list.
