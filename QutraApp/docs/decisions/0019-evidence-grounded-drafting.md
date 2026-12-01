# ADR 0019 — Evidence-grounded finding drafts

**Status:** accepted · 2026-12-01

## Context

A tester spends much of an engagement turning evidence (a scan, a captured response, a TLS handshake) into finding text. A local model can write that text, but its usual failures are the ones that hurt a report most: a version one patch off, a CVE that does not exist, a host nobody scanned, a sentence that sounds right and rests on nothing. A second model asked to judge the first fails in the same ways. Until now the assistant had no structured output at all (ADR 0010, 0012): no model text was ever parsed into a record.

## Decision

1. **Local model only.** Drafting runs on Qutra's own engine (ADR 0016). It never calls a cloud provider; without a ready local model the panel says so and points to the model setup.
2. **A one-shot, schema-constrained turn.** A start may carry `responseSchema` (a JSON Schema object of at most 16 KiB), `maxTokens` (clamped 64–4096) and `temperature` (clamped 0–1, default 0.2). Rust sends it as `response_format` with `strict: true`, so the engine's grammar only lets the model write the draft's shape. Such a turn offers no tools and runs no internet step whatever the switches say; this is enforced in the broker (`StartRequest::may_offer_tools`, `wants_web`), not left to the caller. In the renderer, `completeOnce` wraps it: no conversation is created, and failures arrive as a closed set of codes (`disabled`, `engine_not_ready`, `busy`, `context_exceeded`, `timeout`, `cancelled`, `empty_answer`, `failed`).
3. **Evidence is data.** The selected evidence is packed into labelled entries (E1, E2 …) within a character budget, each fenced by markers that carry a random value the evidence cannot know. Sensitive evidence is left out unless the tester includes it. The system message is fixed text; nothing from the evidence reaches it.
4. **Every sentence cites.** Severity reason, description and impact sentences list the labels they rest on. Remediation may cite nothing; it is then marked as the model's advice.
5. **Code decides what may stand.** A deterministic guard (`src/domain/drafting/guard.ts`) reviews every draft:
   - each hard fact in a cited sentence (address, host, URL, path, port, version, hash, header name, anything quoted) must appear in an entry the sentence cites, in the whole record rather than the part that was sent, or among the investigation's targets;
   - a CVE id must appear in the evidence or in the investigation's dependency audit; a CWE id must be one of the candidates offered; an affected item must appear in the evidence or the targets.
   Rejected identifiers are removed from the structured fields. Prose is never rewritten: a flagged sentence is shown with the reason, and the tester edits it, removes it or marks it "checked by me".
6. **CWE candidates are offered, not guessed.** Up to eight entries from a bundled catalog are ranked by keyword overlap with the evidence and are the only values the schema allows. Until the catalog file is bundled, none are offered and `cwe` stays empty.
7. **Nothing is saved until accepted.** A draft lives in the review panel. It becomes a finding only with no blocking flag left, and the finding records `provenance` (`model_draft`, the model, when it was drafted, how many flags the tester resolved, whether the text was edited). The field is optional, so existing records read unchanged.

## Consequences

- Drafts are slower than free chat (one full answer, no streaming prose) and bounded by the 8,192-token context: about 16,000 characters of evidence per draft.
- The guard can raise a flag on a true sentence, for example a header the evidence names in a different form, or a backticked banner written with a space where the evidence has a slash. Marking it checked costs one click and is counted in the provenance.
- The guard does not judge severity or reasoning. A model that follows an injected instruction and cites the note that carried it passes the guard; the cited entry is in front of the tester. The evaluation set (`src/domain/drafting/eval/`) records this case alongside the ones the guard catches.
- A sentence that claims something is absent ("the response lacks Strict-Transport-Security") passes only when the evidence names the header, as the built-in HTTP check's output does.

## What was rejected

- **A second model as judge.** It shares the first one's blind spots, costs a second turn on an 8,192-token engine, and its verdict cannot be unit-tested.
- **Free text parsed after the fact.** Without the grammar, a local model often wraps or truncates its JSON; the schema makes the shape the engine's problem and leaves one retry for the rare miss.
- **Cloud drafting now.** Evidence is raw output from systems under test; sending it needs its own consent preview, which is later work.
- **Letting the guard rewrite sentences.** A silently corrected sentence is one the tester did not read.

## What requires another ADR

- Drafting with a cloud model.
- Any model output that is saved without the tester accepting it.
- A guard rule that relies on a model rather than on code.
