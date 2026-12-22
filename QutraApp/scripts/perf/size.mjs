/* Sizes that do not depend on the machine's load: the exe, installers, the
   frontend by chunk, what the entry bundle is made of, and the engine folder.

     node scripts/perf/size.mjs [--exe <file>] [--installer <file>] [--engine <folder>]
     node scripts/perf/size.mjs --check --exe <file> [--installer <file>]

   --check only compares the exe and the installer with their budget and fails
   when one is over it (docs/decisions/0022-performance-budget.md). The entry
   bundle has its own check, `npm run bundle:check`. */

import { build } from "vite";
import { existsSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const BUDGET_BYTES = { exe: 16_900_000, installer: 5_900_000 };
const { values: options } = parseArgs({
  options: {
    check: { type: "boolean", default: false },
    exe: {
      type: "string",
      default: path.join(appRoot, "src-tauri/target/release/qutra-labs-perf.exe"),
    },
    engine: { type: "string" },
    installer: { type: "string" },
    top: { type: "string", default: "25" },
  },
});

if (options.check) {
  for (const [name, budget] of Object.entries(BUDGET_BYTES)) {
    if (!options[name]) continue;
    const { size } = await stat(options[name]);
    console.log(`${name}: ${size} bytes, budget ${budget}`);
    if (size > budget) process.exitCode = 1;
  }
  process.exit();
}

const top = Number(options.top);
const kb = (bytes) => Math.round(bytes / 102.4) / 10;

/** The npm package or source folder a module belongs to. */
function origin(id) {
  const file = id.replaceAll("\\", "/").split("?")[0];
  const npm = file.match(/.*\/node_modules\/((?:@[^/]+\/)?[^/]+)/);
  if (npm) return npm[1];
  const own = file.match(/\/src\/([^/]+\/[^/]+)/);
  return own ? `src/${own[1]}` : "other";
}

const bundle = await build({ root: appRoot, logLevel: "error", build: { write: false } });
const entry = bundle.output.find((file) => file.type === "chunk" && file.isEntry);
const parts = new Map();
for (const [id, module] of Object.entries(entry.modules)) {
  parts.set(origin(id), (parts.get(origin(id)) ?? 0) + module.renderedLength);
}

const files = bundle.output
  .map((file) => {
    const bytes = Buffer.from(file.type === "chunk" ? file.code : file.source);
    return {
      file: file.fileName,
      rawKB: kb(bytes.length),
      gzipKB: kb(gzipSync(bytes, { level: 9 }).length),
    };
  })
  .sort((a, b) => b.rawKB - a.rawKB);
const sum = (key) => Math.round(files.reduce((total, file) => total + file[key], 0));

console.log(`Frontend: ${files.length} files, ${sum("rawKB")} KB, ${sum("gzipKB")} KB gzip`);
console.table(files.slice(0, top));
console.log("Entry bundle by origin, before minifying");
console.table(
  [...parts]
    .map(([from, bytes]) => ({ from, KB: kb(bytes) }))
    .sort((a, b) => b.KB - a.KB)
    .slice(0, top),
);

for (const file of [options.exe, options.installer]) {
  if (file && existsSync(file)) console.log(`${path.basename(file)}: ${kb((await stat(file)).size)} KB`);
}
if (options.engine) {
  const rows = [];
  for (const found of await readdir(options.engine, { recursive: true, withFileTypes: true })) {
    if (!found.isFile()) continue;
    const file = path.join(found.parentPath, found.name);
    rows.push({ file: path.relative(options.engine, file), KB: kb((await stat(file)).size) });
  }
  console.log("Engine folder");
  console.table(rows.sort((a, b) => b.KB - a.KB));
}
