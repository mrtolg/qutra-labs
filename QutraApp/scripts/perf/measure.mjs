/* Measures the perf build: start, idle and load.

     node scripts/perf/build.mjs                    build it first
     node scripts/perf/measure.mjs start --runs 5
     node scripts/perf/measure.mjs idle --seconds 120
     node scripts/perf/measure.mjs load --runs 5
     node scripts/perf/measure.mjs model --engine <folder> --model qwen2.5:7b

   `idle --keep` uses the perf profile as it is. Once Private Lab has been turned
   on by hand in the perf window, it also samples an open terminal.

   `model` copies an engine folder that is already on this computer into the
   perf profile and reads the model from Ollama's store; it downloads nothing.
   The build has its own identifier, so its database and WebView2 profile are
   under app.contextos.desktop.perf and this script may delete them. Nothing
   starts while another copy of the app runs (launch.ps1). Timings need a quiet
   machine; sizes, counts and memory hold on a busy one. */

import { chromium } from "@playwright/test";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, promisify } from "node:util";
import { asWrites, documents, PREFERENCES } from "./seed.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(here, "../..");
const IDENTIFIER = "app.contextos.desktop.perf";
const DB = "sqlite:contextos.db";
const PORT = 9338;
const profiles = [process.env.APPDATA, process.env.LOCALAPPDATA].map((root) =>
  path.join(root, IDENTIFIER),
);

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    exe: {
      type: "string",
      default: path.join(appRoot, "src-tauri/target/release/qutra-labs-perf.exe"),
    },
    runs: { type: "string", default: "5" },
    seconds: { type: "string", default: "120" },
    label: { type: "string", default: "run" },
    keep: { type: "boolean", default: false },
    engine: { type: "string" },
    model: { type: "string", default: "qwen2.5:7b" },
  },
});
const runs = Number(options.runs);

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function powershell(script, args, env = {}) {
  const { stdout } = await promisify(execFile)(
    "powershell",
    [
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      path.join(here, script),
      ...args.map(String),
    ],
    { env: { ...process.env, ...env }, maxBuffer: 1 << 24, windowsHide: true },
  );
  return stdout.trim() ? JSON.parse(stdout) : null;
}

/* ---------- The app ---------- */

const windowDo = (app, action) =>
  powershell("window.ps1", [
    "-ProcessId",
    app.pid,
    "-StartedAt",
    app.startedAt,
    "-Action",
    action,
  ]);

/** Starts the app, runs `work`, and closes it whatever happened. */
async function withApp(work) {
  const app = await powershell("launch.ps1", ["-Exe", options.exe], {
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`,
  });
  try {
    return await work(app);
  } finally {
    await windowDo(app, "close");
    // WebView2 lets go of its profile a moment after the window is gone.
    await pause(1500);
  }
}

/** Runs `work` with the app's page. The connection is closed afterwards: an
    open one costs CPU and would show up in an idle sample. */
async function withPage(work) {
  const deadline = Date.now() + 30_000;
  let browser;
  let page;
  while (!page) {
    if (Date.now() > deadline) throw new Error("The app's page did not appear");
    try {
      browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
      page = browser
        .contexts()[0]
        ?.pages()
        .find((candidate) => candidate.url() !== "about:blank");
      if (!page) await browser.close();
    } catch {
      // WebView2 is still starting.
    }
    if (!page) await pause(100);
  }
  try {
    return await work(page);
  } finally {
    await browser.close();
  }
}

const invoke = (page, command, args = {}) =>
  page.evaluate(([name, payload]) => window.__TAURI_INTERNALS__.invoke(name, payload), [
    command,
    args,
  ]);

/** A clean profile past the first-run pages, with the load documents if asked. */
async function prepareProfile({ loaded, preferences = {} }) {
  for (const profile of profiles) {
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  }
  await withApp(() =>
    withPage(async (page) => {
      await page.waitForTimeout(3000);
      const { identifier } = await invoke(page, "runtime_profile");
      if (identifier !== IDENTIFIER) throw new Error(`Wrong profile: ${identifier}`);
      await invoke(page, "storage_apply_writes", {
        db: DB,
        writes: [
          { kind: "setKv", key: "preferences", value: JSON.stringify({ ...PREFERENCES, ...preferences }) },
          ...(loaded ? asWrites(documents()) : []),
        ],
      });
    }),
  );
}

/* ---------- Numbers ---------- */

/** Median and range of every field over the runs. */
function summary(rows) {
  return Object.fromEntries(
    Object.keys(rows[0]).map((key) => {
      const values = rows.map((row) => row[key]).sort((a, b) => a - b);
      return [
        key,
        { median: values[Math.floor(values.length / 2)], min: values[0], max: values.at(-1) },
      ];
    }),
  );
}

/** Files of the profile changed since `since`. */
async function filesWritten(since) {
  const files = [];
  for (const profile of profiles.filter(existsSync)) {
    for (const entry of await readdir(profile, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const file = path.join(entry.parentPath, entry.name);
      const info = await stat(file).catch(() => null);
      if (info && info.mtimeMs > since) {
        files.push({ file: path.relative(profile, file), KB: Math.round(info.size / 1024) });
      }
    }
  }
  return files;
}

async function sample(app, seconds) {
  const since = Date.now();
  const processes = await powershell("sample.ps1", ["-ProcessId", app.pid, "-Seconds", seconds]);
  const group = (rows) => {
    const total = (key) => Math.round(rows.reduce((sum, row) => sum + row[key], 0) * 10) / 10;
    return {
      privateMB: total("privateMB"),
      workingSetMB: total("workingSetMB"),
      cpuPercentOfOneCore: Math.round((total("cpuMs") / 10 / seconds) * 100) / 100,
      switchesPerSec: total("switchesPerSec"),
      writtenKB: total("writtenKB"),
    };
  };
  return {
    app: group(processes.filter((p) => p.role === path.basename(options.exe))),
    webview: group(processes.filter((p) => p.role.startsWith("webview:"))),
    processes,
    filesWritten: await filesWritten(since),
  };
}

/* ---------- Start ---------- */

/** Page milestones in ms since the process started. "Useful" is the largest
    paint (the boot screen is the first); "settled" is the end of the last long
    task before the page went quiet, when input answers at once. */
async function milestones(app, page) {
  const at = await page.evaluate(async () => {
    const buffered = (type) =>
      new Promise((resolve) => {
        const seen = [];
        const observer = new PerformanceObserver((list) => seen.push(...list.getEntries()));
        observer.observe({ type, buffered: true });
        setTimeout(() => {
          observer.disconnect();
          resolve(seen);
        }, 100);
      });
    const paints = await buffered("largest-contentful-paint");
    const long = await buffered("longtask");
    const largest = paints.at(-1)?.startTime ?? 0;
    return {
      origin: performance.timeOrigin,
      first: performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? 0,
      largest,
      settled: Math.max(largest, ...long.map((task) => task.startTime + task.duration)),
      longTasks: long.reduce((sum, task) => sum + task.duration, 0),
    };
  });
  const page0 = at.origin - app.startedAt;
  return {
    windowMs: app.windowMs,
    pageStartMs: Math.round(page0),
    firstPaintMs: Math.round(page0 + at.first),
    usefulPaintMs: Math.round(page0 + at.largest),
    settledMs: Math.round(page0 + at.settled),
    longTaskMs: Math.round(at.longTasks),
  };
}

async function measureStart() {
  const result = {};
  for (const loaded of [false, true]) {
    await prepareProfile({ loaded });
    const rows = [];
    for (let i = 0; i < runs; i++) {
      rows.push(
        await withApp((app) =>
          withPage(async (page) => {
            await page.waitForTimeout(3000);
            return milestones(app, page);
          }),
        ),
      );
    }
    result[loaded ? "loadedStore" : "emptyStore"] = summary(rows);
  }
  return result;
}

/* ---------- Idle ---------- */

const INVESTIGATION = "#/lab?e=perf-eng-0000";

/** Opens `hash` and lets the page go quiet. */
async function settleOn(hash) {
  const seen = await withPage(async (page) => {
    await page.evaluate((to) => {
      location.hash = to;
    }, hash);
    await page.waitForTimeout(3000);
    return page.evaluate(() => ({
      nodes: document.querySelectorAll("*").length,
      animations: document.getAnimations().filter((a) => a.playState === "running").length,
    }));
  });
  await pause(5000);
  return seen;
}

/** What the page itself believes. Playwright makes every page it is attached to
    report "visible", so this asks over the bare protocol. */
async function visibility() {
  const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  const socket = new WebSocket(targets.find((target) => target.type === "page").webSocketDebuggerUrl);
  await new Promise((resolve) => socket.addEventListener("open", resolve));
  const answer = new Promise((resolve) =>
    socket.addEventListener("message", ({ data }) => resolve(JSON.parse(data).result.result.value)),
  );
  socket.send(
    JSON.stringify({
      id: 1,
      method: "Runtime.evaluate",
      params: { expression: "document.visibilityState" },
    }),
  );
  const state = await answer;
  socket.close();
  return state;
}

async function measureIdle() {
  const seconds = Number(options.seconds);
  if (!options.keep) await prepareProfile({ loaded: true });
  return withApp(async (app) => {
    const result = {};
    const granted = await withPage((page) => invoke(page, "private_tools_consent"));
    for (const [name, hash] of [
      ["home", "#/overview"],
      ["investigation", `${INVESTIGATION}&view=overview`],
      ...(granted ? [["terminal", "#/terminal"]] : []),
    ]) {
      result[name] = { page: await settleOn(hash), ...(await sample(app, seconds)) };
    }
    await windowDo(app, "minimize");
    await pause(10_000);
    result.minimised = { page: { visibility: await visibility() }, ...(await sample(app, seconds)) };
    return result;
  });
}

/* ---------- Load ---------- */

const openHash = async ({ hash, selector }) => {
  location.hash = hash;
  while (!document.querySelector(selector)) await new Promise((next) => setTimeout(next, 4));
};

const choose = async ({ selector, value }) => {
  const select = document.querySelector(selector);
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, value);
  select.dispatchEvent(new Event("change", { bubbles: true }));
};

const scrollThrough = async () => {
  const [longest] = [...document.querySelectorAll("*")]
    .filter((el) => el.scrollHeight > el.clientHeight + 200)
    .filter((el) => /auto|scroll/.test(getComputedStyle(el).overflowY))
    .sort((a, b) => b.scrollHeight - a.scrollHeight);
  for (let i = 1; longest && i <= 20; i++) {
    longest.scrollTop = (longest.scrollHeight * i) / 20;
    await new Promise(requestAnimationFrame);
  }
};

/** Runs `act` in the page and times it to the frame after its last update. */
function timed(page, act, argument) {
  return page.evaluate(
    async ([source, value]) => {
      const long = [];
      const observer = new PerformanceObserver((list) => long.push(...list.getEntries()));
      observer.observe({ type: "longtask" });
      const started = performance.now();
      await (0, eval)(`(${source})`)(value);
      await new Promise((next) => requestAnimationFrame(() => requestAnimationFrame(next)));
      const ms = performance.now() - started;
      await new Promise((next) => setTimeout(next, 150));
      observer.disconnect();
      return {
        ms: Math.round(ms),
        longTaskMs: Math.round(long.reduce((sum, task) => sum + task.duration, 0)),
        nodes: document.querySelectorAll("*").length,
      };
    },
    [act.toString(), argument],
  );
}

const STATUS = 'select[id^="finding-status-"]';
const SEVERITY = ".lab-filter-bar select";
const inLab = (rest, selector) => ({ hash: `${INVESTIGATION}&${rest}`, selector });

/** Each step with its argument; `round` alternates the value that is saved. */
const steps = (round) => ({
  openList: [openHash, { hash: "#/lab?list=1", selector: ".lab-page--list" }],
  openFindings: [openHash, inLab("view=findings", '[data-testid="lab-findings"]')],
  filterFindings: [choose, { selector: SEVERITY, value: "high" }],
  clearFilter: [choose, { selector: SEVERITY, value: "" }],
  openEvidence: [openHash, inLab("view=evidence", ".lab-table-pick")],
  scrollEvidence: [scrollThrough],
  openRecord: [openHash, inLab("view=evidence&item=perf-evidence-0500", ".inspector-stack")],
  openFinding: [openHash, inLab("view=findings&item=perf-finding-0000", STATUS)],
  saveFinding: [choose, { selector: STATUS, value: round % 2 ? "new" : "confirmed" }],
  openHome: [openHash, { hash: "#/overview", selector: ".home-panel" }],
});

/** What the app process writes when one record of the longest collection
    changes. The page sends the whole collection for every edit. */
async function editCost(app, page) {
  const { evidence } = documents();
  const rows = [];
  for (let round = 0; round < runs; round++) {
    evidence[1500].title = `Edited ${round}`;
    const before = await powershell("sample.ps1", ["-ProcessId", app.pid, "-Seconds", 0]);
    const started = performance.now();
    await invoke(page, "storage_apply_writes", { db: DB, writes: asWrites({ evidence }) });
    const ms = Math.round(performance.now() - started);
    const after = await powershell("sample.ps1", ["-ProcessId", app.pid, "-Seconds", 0]);
    const written = (processes) =>
      processes.find((p) => p.role === path.basename(options.exe)).writtenTotalKB;
    rows.push({ ms, writtenKB: Math.round(written(after) - written(before)) });
  }
  return summary(rows);
}

async function measureLoad() {
  await prepareProfile({ loaded: true });
  return withApp(async (app) => {
    const measured = await withPage(async (page) => {
      await page.waitForTimeout(3000);
      const rows = {};
      for (let round = 0; round < runs; round++) {
        for (const [name, [act, argument]] of Object.entries(steps(round))) {
          (rows[name] ??= []).push(await timed(page, act, argument));
          await page.waitForTimeout(500);
        }
      }
      const heapMB = await page.evaluate(() =>
        Math.round(performance.memory.usedJSHeapSize / 1e6),
      );
      return {
        heapMB,
        editOneOf2000: await editCost(app, page),
        steps: Object.fromEntries(Object.entries(rows).map(([name, list]) => [name, summary(list)])),
      };
    });
    return { ...measured, memory: await sample(app, 5) };
  });
}

/* ---------- Local model ---------- */

const engineRow = async (app) => {
  const { processes } = await sample(app, 1);
  const engine = processes.find((p) => p.role === "llama-server.exe");
  return engine ? { privateMB: engine.privateMB, workingSetMB: engine.workingSetMB, gpuMB: engine.gpuMB } : null;
};

async function untilEngine(page, phase, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const { status } = await invoke(page, "local_engine_status");
    if (status.phase === phase) return Date.now();
    if (Date.now() > deadline) throw new Error(`Engine is ${status.phase}, waited for ${phase}`);
    await page.waitForTimeout(250);
  }
}

/** One question to the local model: ms to its first and last token. */
const ask = (page, model) =>
  page.evaluate(async (name) => {
    const tauri = window.__TAURI_INTERNALS__;
    const requestId = crypto.randomUUID();
    const started = performance.now();
    let first = 0;
    return new Promise((resolve, reject) => {
      const handler = tauri.transformCallback(({ payload }) => {
        if (payload.requestId !== requestId) return;
        if (payload.kind === "token") first ||= performance.now() - started;
        if (payload.kind === "error") reject(new Error(payload.message));
        if (payload.kind === "done") {
          resolve({ firstTokenMs: Math.round(first), lastTokenMs: Math.round(performance.now() - started) });
        }
      });
      const request = {
        requestId,
        enabled: true,
        model: name,
        contextTokens: 8192,
        autoApproveReads: false,
        agentToolsEnabled: false,
        messages: [{ role: "user", content: "In two sentences, what is a TLS certificate chain?" }],
      };
      tauri
        .invoke("plugin:event|listen", { event: "assistant://stream", target: { kind: "Any" }, handler })
        .then(() => tauri.invoke("assistant_start", { request }))
        .then((outcome) => outcome.accepted || reject(new Error(outcome.reason)))
        .catch(reject);
    });
  }, model);

async function measureModel() {
  if (!options.engine) throw new Error("--engine <folder> is required (nothing is downloaded)");
  await prepareProfile({
    loaded: false,
    preferences: { localAssistantEnabled: true, aiProvider: "ollama", ollamaModel: options.model },
  });
  await cp(options.engine, path.join(profiles[1], "engine"), { recursive: true });
  return withApp((app) =>
    withPage(async (page) => {
      await page.waitForTimeout(10_000);
      const atLaunch = await invoke(page, "local_engine_status");
      const result = { phaseTenSecondsAfterLaunch: atLaunch.status.phase };
      const cold = await ask(page, options.model);
      result.firstQuestion = cold;
      result.nextQuestion = await ask(page, options.model);
      result.loaded = await engineRow(app);
      await invoke(page, "local_engine_set_idle", { minutes: 1 });
      const idleFrom = Date.now();
      result.unloadedAfterSec = Math.round(((await untilEngine(page, "stopped", 180_000)) - idleFrom) / 1000);
      result.afterUnload = await engineRow(app);
      return result;
    }),
  );
}

/* ---------- Run ---------- */

const modes = { start: measureStart, idle: measureIdle, load: measureLoad, model: measureModel };
const mode = positionals[0];
if (!Object.hasOwn(modes, mode ?? "")) {
  throw new Error(`Usage: measure.mjs <${Object.keys(modes).join("|")}> [--runs n] [--seconds n]`);
}
const at = new Date().toISOString();
const report = JSON.stringify({ mode, at, result: await modes[mode]() }, null, 1);
const file = path.join(appRoot, "test-results/perf", `${options.label}-${mode}.json`);
await mkdir(path.dirname(file), { recursive: true });
await writeFile(file, report);
console.log(report);
console.log(`Written to ${file}`);
