/* Builds the app as its own program for measuring: same code and release
   profile, but its own name and identifier, so it never opens the installed
   app's data. No installer.

     node scripts/perf/build.mjs [--timings]

   Run it from a shell with the MSVC environment (scripts/msvc-env.ps1). */

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const shipped = JSON.parse(readFileSync(path.join(appRoot, "src-tauri/tauri.conf.json"), "utf8"));
const config = {
  productName: "Qutra Labs Perf",
  mainBinaryName: "qutra-labs-perf",
  identifier: "app.contextos.desktop.perf",
  // Nobody should take this window for the installed app's.
  app: { windows: [{ ...shipped.app.windows[0], title: "Qutra Labs Perf (test data)" }] },
};
const cargoArgs = process.argv.includes("--timings") ? ["--", "--timings"] : [];
const { status } = spawnSync(
  process.execPath,
  [
    path.join(appRoot, "node_modules/@tauri-apps/cli/tauri.js"),
    "build",
    "--no-bundle",
    "--config",
    JSON.stringify(config),
    ...cargoArgs,
  ],
  {
    cwd: appRoot,
    stdio: "inherit",
    env: { ...process.env, CARGO_TARGET_DIR: path.join(appRoot, "src-tauri/target") },
  },
);
process.exit(status ?? 1);
