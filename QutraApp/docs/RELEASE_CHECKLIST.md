# Release Checklist

Follow these steps to cut a Qutra Labs release.

## 1. Version bump (keep all in sync)

- [ ] `package.json` → `version`
- [ ] `src-tauri/Cargo.toml` → `version`
- [ ] `src-tauri/tauri.conf.json` → `version`
- [ ] `src/lib/appMeta.ts` → `APP_VERSION`
- [ ] `CHANGELOG.md` → move `[Unreleased]` items under a new dated version

## 2. Verify

- [ ] `npm ci`
- [ ] `npm run typecheck`
- [ ] `npm run lint`
- [ ] `npm test`
- [ ] `npm run build`
- [ ] `npm run test:e2e`
- [ ] `cargo fmt --check` (in `src-tauri/`)
- [ ] `cargo clippy --all-targets --all-features -- -D warnings`
- [ ] `cargo test`
- [ ] `npm run tauri build`

> The Windows resource compiler (`rc.exe`) fails on a checkout path with
> non-ASCII characters or quotes; build from an ASCII path or a directory
> junction. `scripts/msvc-env.ps1` loads the MSVC environment.

## 3. Performance budget

The numbers and the reasons are in
[ADR 0022](decisions/0022-performance-budget.md). Sizes, counts and memory hold
on a busy machine; for the timings, close other work and take the medians.

- [ ] Entry bundle: `npm run bundle:check` (part of `npm run build`).
- [ ] Exe and installer, from the release build:
      `node scripts/perf/size.mjs --check --exe "<exe>" --installer "<setup.exe>"`.
      The release workflow runs the same check.
- [ ] Build the perf copy, which has its own data folder:
      `node scripts/perf/build.mjs`, from a shell that ran
      `scripts/msvc-env.ps1`. Close Qutra Labs before measuring; the script
      refuses to start beside it.
- [ ] `node scripts/perf/measure.mjs start`, `idle` and `load`; compare the
      medians with the budget table.
- [ ] A number over budget is a release blocker until it is fixed or the budget
      is changed in the ADR with the reason.

## 4. Installer verification

- [ ] Launch the generated release `.exe` (not `tauri dev`); confirm the window
      renders with no dev server.
- [ ] Complete onboarding, create/edit data, restart the app, confirm the data
      persisted (SQLite at `%APPDATA%\app.contextos.desktop\contextos.db`).
- [ ] Grant Private Lab through the native dialog, register a tool, run it
      against an in-scope target and confirm the run, its logs and the
      scope refusal for an out-of-scope target.
- [ ] Switch through all six languages, light and dark mode and high contrast.
- [ ] Inspect the icon in the window, taskbar, executable and installer.
- [ ] Install with the NSIS installer, launch the installed app, verify
      uninstall behavior.

## 5. Signing (optional)

- [ ] If signing, sign with a real Authenticode certificate and verify with
      `signtool verify /pa`. Never claim the binary is signed otherwise.

## 6. Sign-off

- [ ] CI is green on the commit being tagged.
- [ ] Sections 2 to 4 were done on the artifacts being published, not on an
      earlier build: Settings › About shows the tagged commit without `-dirty`.
- [ ] The installer of the version users have now is at hand, and so is a copy
      of `%APPDATA%\app.contextos.desktop` made before this version first ran.
- [ ] One named person has read the results and says "release".

## 7. Publish

- [ ] Generate `SHA256SUMS.txt` from the final artifacts.
- [ ] Tag: `git tag vX.Y.Z && git push origin vX.Y.Z`
- [ ] The `release.yml` workflow builds and drafts a GitHub Release; attach the
      installer, verify hashes, then publish.

## 8. Rolling back an install

Installing and uninstalling leave the data folder alone, so going back is a
matter of the program and, when the schema moved, of the data.

Roll back when the app does not start, data is missing or cannot be saved, a
consent or scope check does not hold, or the engine does not stop with the app.

1. Close Qutra Labs. No `Qutra Labs.exe` or `llama-server.exe` may be left.
2. Copy `%APPDATA%\app.contextos.desktop` somewhere safe. This copy holds
   whatever was entered since the update.
3. Run the previous version's installer over the new one. It replaces the
   program, not the data.
4. If the new version added a migration (`src-tauri/migrations/` differs between
   the two tags), the previous one refuses the newer database. Put back the
   data folder saved before the update; what was entered since is only in
   the copy from step 2.
5. Start the app and check Settings › About, one investigation with its files,
   and that an edited finding is still there after a restart.
6. Keys stay in Windows Credential Manager and the engine and models under
   `%LOCALAPPDATA%\app.contextos.desktop`; neither needs a step.
7. Withdraw the release: mark it as a pre-release, say why in its notes, and
   leave the tag in place.
