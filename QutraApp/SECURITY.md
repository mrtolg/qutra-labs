# Security Policy

## Supported Versions

Qutra Labs is pre-1.0 and has no published release yet. Security fixes go to
the `main` branch.

## Reporting a Vulnerability

Please report security issues **privately** so they can be addressed before
public disclosure.

- Preferred: open a [GitHub Security Advisory](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability)
  on this repository ("Report a vulnerability" under the Security tab). This
  keeps the report private until a fix is ready.
- If you cannot use GitHub advisories, open a regular issue that contains **no
  exploit details** asking a maintainer to arrange a private channel.

Please do **not** open a public issue that includes exploit details, and do not
disclose the issue publicly until a fix is on `main`.

_No email address is published for this project; use the GitHub Security
Advisory workflow above._

### What to include

- A description of the vulnerability and its impact
- Steps to reproduce (proof of concept if possible)
- Affected version(s) and platform
- Any suggested remediation

### Response

- Reports are acknowledged within a few days.
- You will be kept informed of progress, and the disclosure timeline is agreed
  with you.
- With your consent, you are credited in the changelog.

## Security Model

Qutra Labs is local-first: no account and no telemetry. It makes network
requests only when you use a feature that needs one: a cloud AI connection you
set up, web access for the assistant, a built-in network tool, the GitHub
integration, a registered tool's logo (fetched once per tool), or the one-time
download of the local engine. Key protections:

- A strict Content Security Policy and a narrow Tauri capability set: the
  interface has no filesystem, shell, SQL or network access of its own.
- Every IPC payload is validated in Rust; processes start from argument
  vectors, never shell strings.
- Private Lab consent is held by the Rust core and can be granted only through
  a native dialog. Tools run only from registered, re-hashed executables.
- Secrets are kept in Windows Credential Manager, never in SQLite, frontend
  storage, logs or exports, and the interface cannot read them back.
- Secrets are masked before a cloud AI request is sent.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and
[ADR 0003](docs/decisions/0003-security-boundaries.md) for details.
