# ADR 0011 — Product name "Qutra Labs", internal identifier "contextos"

**Status:** accepted · 2026-07-29

## Decision

The product was first called ContextOS. It is now Qutra Labs. The two names are
kept apart on purpose.

| | Value | Where |
|---|---|---|
| **Product name** | `Qutra Labs` | Window title, installer (`productName`), `index.html` `<title>`, `app.name` in all six locales, the termbase's do-not-translate list |
| **Internal identifier** | `contextos` | npm package name, Tauri `identifier` (`app.contextos.desktop`), `contextos.db`, the `contextos.v1.*` storage keys, the credential-store service name, import/export markers |

Renaming the internal identifier to match the product was considered and
rejected.

## Why the identifier stays

The Tauri `identifier` decides the app data folder, and the same string is the
Windows Credential Manager service name. Changing either on an installed copy
would orphan:

- `contextos.db`, which holds all of the user's records;
- the native tool registry, run ledger and investigation files;
- the Private Lab consent marker (ADR 0007), which would silently read as "not
  granted";
- every saved API key and the GitHub token;
- the WebView2 profile, and with it the first-paint theme in localStorage.

To the user this would look like data loss. Cosmetic consistency is not worth
that risk. A rename would need a migration that moves each of these, and that
is a separate decision.

## The real risk: find-and-replace in either direction

The split is fragile, and it has broken once: a brand find-and-replace also
rewrote a literal file name in a Lab hint and produced a path that does not
exist, in all six locales. The key-parity tests could not see it, because the
key was present and translated.

So the decision is locked by tests (`src/lib/i18n/naming.test.ts`):

- `app.name`, `productName`, the window title and `<title>` must be
  **Qutra Labs**;
- the package name, bundle identifier, database name and storage key prefix
  must stay **contextos**;
- no translated string may put the product name inside a path, file name or
  identifier (`Qutra Labs.db`, `Qutra Labs/logs`);
- no user-visible string may present the internal identifier as a brand.

`i18n.test.ts` also checks that the fixture hint points at a file that exists.

## Consequences

- No rename was made; the data folder and saved keys are preserved.
- `contextos` in code, paths and package metadata is intentional, not a leftover.
- Anyone who later "fixes the branding" is stopped by the tests in both
  directions.
