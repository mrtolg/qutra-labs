# Contributing

Setup, run and test commands are in the [app README](README.md). Every check
listed there runs in CI and must pass before a change is merged.

## Conventions

- **Rust owns anything that touches the machine.** Files, processes, network
  requests and secrets go through a Tauri command that validates its input and
  uses argument vectors, never a shell string. The renderer names things by id.
  See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the trust boundary.
- **Secrets** live in Windows Credential Manager only, never in SQLite,
  localStorage, logs or exports.
- **Data.** Records are validated with zod. A schema change is a new migration
  in both `src/lib/db/migrations.ts` and `src-tauri/migrations/`, with the same
  version number. Never edit an applied migration.
- **Copy.** Every user-facing string goes into all six locales in
  `src/lib/i18n/` (en, tr, de, es, fr, it); the key-parity test fails
  otherwise. Strings not needed on first paint go in `src/lib/i18n/deferred/`.
- **Styles** use the tokens in `src/styles/tokens.css` and `themes.css`; see
  [docs/DESIGN.md](docs/DESIGN.md).
- **Browser build.** `npm run dev` runs without the native core. It must report
  native features as unavailable, never fake a native success.
- **Bundle budget.** `npm run build` fails when the initial JavaScript exceeds
  the budget in `scripts/check-bundle-budget.mjs`.
- **E2E port.** Vite and Playwright share `QUTRA_E2E_PORT` (default `5174`). A
  second checkout on the same machine sets a different value.
- **Decisions** that change a security boundary get an ADR in
  `docs/decisions/`.

## Pull requests

Keep a change focused, add a test that fails without it, add a line to
`CHANGELOG.md` under "Unreleased", and say how you verified it.

Contributions are licensed under the project's license, PolyForm Strict 1.0.0 (see [LICENSE](../LICENSE)).
