# Changelog

## Unreleased

- Reports export as a Word document as well as Markdown, from one model: cover,
  scope, executive summary, findings, and an evidence appendix with full
  SHA-256 hashes. The summary can be drafted by the local model and is used only
  once its flagged sentences are settled.
- The Report view says which findings are left out and why, links to them, and
  asks before exporting without them.
- Findings can be retested: built-in checks and program runs on files run again
  through the same gates, old and new output are compared line by line, and the
  outcome is recorded with a note. The report lists each finding's latest retest.
- A piece of evidence keeps one number (E1, E2 …) in its investigation, in the
  retest and in the report, also after other evidence is deleted.
- The project is now licensed under PolyForm Internal Use 1.0.0 (use and private
  changes for your own business, no distribution) instead of MIT. Copies already
  received under MIT or PolyForm Strict keep that licence.
- Dependencies updated for published security advisories; `cargo audit` reports
  no vulnerabilities. SQLite moves to the patched release through
  `tauri-plugin-sql` 2.7 and `sqlx` 0.9, and Tauri to 2.13.

## 0.1.0

First public version. No installer has been published yet; build from source.

- Investigations with an authorisation scope, targets, files, tool runs,
  evidence, findings and a Markdown report, kept in a folder per investigation.
- Registered external tools pinned by path, SHA-256 and Authenticode state, run
  by a Rust supervisor with argument vectors, timeouts, output caps,
  cancellation and an emergency stop. Runs against a target need a fresh scope
  decision for that target.
- ExifTool, YARA and capinfos run on verified read-only copies of an
  investigation's files; built-in analyzers for PE files, images, strings and
  entropy.
- Built-in network tools (RDAP, TLS, HTTP security headers, OSV dependency
  check) behind a guard against private addresses and DNS rebinding.
- An assistant on a bundled llama.cpp engine or on Anthropic and
  OpenAI-compatible services, with secrets masked before anything leaves and
  per-call approval for the three actions it may propose.
- Embedded terminal, optional read-only GitHub integration, six interface
  languages.

[Unreleased]: https://github.com/mrtolg/qutra-labs/commits/main
