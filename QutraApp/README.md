# Qutra Labs app

The Tauri 2 application: a React 19 / TypeScript interface in `src/` and the
Rust core in `src-tauri/`. What the app does is described in the
[root README](../README.md); how it is built is in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Prerequisites

- Node.js 20+ and npm 10+
- Rust stable with the MSVC toolchain
- Visual Studio Build Tools, "Desktop development with C++"
- Microsoft Edge WebView2 Runtime

## Run

```powershell
npm ci
npm run tauri dev      # desktop app
npm run dev            # browser build at http://localhost:5174, native calls simulated
```

## Test

```powershell
npm run typecheck
npm run lint
npm test               # Vitest
npm run test:e2e       # Playwright, against the browser build
cd src-tauri
cargo fmt --check
cargo clippy --all-targets --all-features -- -D warnings
cargo test
```

## Build

```powershell
npm run build          # web bundle, with the size budget check
npm run tauri build    # Windows installer (NSIS and MSI)
```

`rc.exe` fails when the checkout path contains non-ASCII characters or quotes;
build from an ASCII path or a directory junction.
