# Qutra Labs Product Termbase

**Version:** 2 · **Status:** enforced by `src/lib/i18n/termbase.test.ts`

This glossary records the approved domain terms. The structured data lives in
`src/lib/i18n/termbase.ts`; this file explains the decisions. Turkish is the
reviewed baseline. German, Spanish, French and Italian get the same structural
checks (key parity, placeholder parity, no raw keys, brand preservation) through
`i18n.test.ts` and `termbase.test.ts`.

## How it is enforced

- **Approved-term binding.** Each concept binds to one or more catalog keys
  whose value must equal the approved translation. Drift fails the test.
- **Disallowed literals.** Known bad translations may not appear anywhere in the
  Turkish catalog (substring match).
- **Do-not-translate brands.** If an English string contains a brand or
  technical token, every locale must keep it verbatim.
- **No raw keys.** No locale value may equal its own message key.

## Turkish terminology decisions

| English concept | Approved Turkish | Notes |
| --- | --- | --- |
| Home | Ana Sayfa | Top bar |
| Investigation | İnceleme (top bar: İncelemeler) | Internal id: engagement. Replaces "güvenlik çalışması" everywhere |
| Project | Proje (nav: Projeler) | Internal id: workspace. Never "çalışma alanı", which had also meant the work mode, an engagement, a run and a working folder |
| Session | Oturum (nav: Oturumlar) | |
| Task | Görev (nav: Görevler) | |

A tool run is "tarama" in Turkish copy.

**Disallowed in Turkish:** "Parçacık Kasası", "İçgörüler", "Yeni parçacık" (old
mistranslations of retired screens) and "güvenlik çalışması" with its
capitalised forms.

## Do-not-translate list

`Qutra Labs`, `GitHub`, `JWT`, `Regex`, `Nmap`, `CVE`, `CWE`, `CVSS`, `SARIF`,
`MITRE ATT&CK`. Brand and technical names stay unchanged unless normal
target-language grammar requires surrounding words.

## Changing a term

Update `termbase.ts` and this file in the same commit, bump `TERMBASE_VERSION`
when a shipped approved term changes, and let the test confirm the catalogs
comply.
