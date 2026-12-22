/**
 * Packaged native smoke: records written in the real desktop build are on disk
 * and come back after the app is closed and started again.
 *
 *   npx tauri build --no-bundle --config src-tauri/tauri.smoke.conf.json
 *   $env:QUTRA_EXE = "...\qutra-labs-smoke.exe"
 *   node scripts/packaged-native-smoke.mjs
 *
 * Only the smoke build is ever started: its identifier gives it a data folder
 * of its own. Redirecting APPDATA would not, because Tauri asks Windows for
 * the known folder and never reads the variable. Tools are not covered: Private
 * Lab and a tool's program are confirmed in native dialogs. The saved API keys
 * and the GitHub sign-in are shared by every build, so nothing here opens the
 * pages that read them.
 */
import { chromium } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import { readFile } from "node:fs/promises";

const SMOKE_IDENTIFIER = "app.contextos.desktop.smoke";
const PORT = 9338;

const executable = process.env.QUTRA_EXE;
if (!executable) throw new Error("QUTRA_EXE is required");
if (!(await readFile(executable)).includes(SMOKE_IDENTIFIER)) {
  throw new Error(`${executable} is not the smoke build; it would open the installed app's data.`);
}

async function until(what, check, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const result = await check().catch(() => undefined);
    if (result) return result;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for ${what}`);
}

const invoke = (page, cmd, args = {}) =>
  page.evaluate(({ cmd, args }) => window.__TAURI_INTERNALS__.invoke(cmd, args), { cmd, args });

async function launch() {
  const child = spawn(executable, [], {
    env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` },
    stdio: "ignore",
  });
  try {
    const endpoint = `http://127.0.0.1:${PORT}`;
    await until("the WebView", async () => (await fetch(`${endpoint}/json/version`)).ok);
    const browser = await chromium.connectOverCDP(endpoint);
    const page = await until("the page", async () =>
      browser.contexts()[0].pages().find((candidate) => candidate.url().includes("tauri.localhost")),
    );
    const profile = await until("the native bridge", () => invoke(page, "runtime_profile"));
    if (profile.identifier !== SMOKE_IDENTIFIER) {
      throw new Error(`Not the smoke profile: ${JSON.stringify(profile)}`);
    }
    // The first start opens the setup; the app is ready once that is skipped.
    const skip = page.getByRole("button", { name: /^(Skip setup|Kurulumu atla)$/ });
    const ready = page.locator('html[data-app-ready="true"]');
    await skip.or(ready).first().waitFor({ state: "attached" });
    if (await skip.isVisible()) await skip.click();
    await ready.waitFor({ state: "attached" });
    return { child, browser, page, profile };
  } catch (error) {
    child.kill();
    throw error;
  }
}

/** Close the window as the user does, so the app's own exit runs: without /F,
    taskkill asks the window to close. */
async function close({ child, browser }) {
  const exited = new Promise((resolve) => child.once("exit", resolve));
  await browser.close().catch(() => {});
  execFileSync("taskkill", ["/PID", String(child.pid)], { stdio: "ignore" });
  const ended = await Promise.race([
    exited.then(() => true),
    new Promise((resolve) => setTimeout(() => resolve(false), 15_000)),
  ]);
  if (!ended) {
    child.kill();
    throw new Error("The app did not exit within 15 s of closing its window");
  }
}

const TITLE = `Native smoke ${Date.now()}`;

const first = await launch();
try {
  const { records } = await invoke(first.page, "storage_load", { db: "sqlite:contextos.db" });
  const now = Date.now();
  const engagement = { id: `eng_smoke${now}`, title: TITLE, purpose: "training_lab", createdAt: now, updatedAt: now };
  await invoke(first.page, "storage_apply_writes", {
    db: "sqlite:contextos.db",
    writes: [
      {
        kind: "replaceCollection",
        collection: "engagements",
        records: [
          ...records
            .filter((record) => record.collection === "engagements")
            .map(({ id, data }) => ({ id, data })),
          { id: engagement.id, data: JSON.stringify(engagement) },
        ],
      },
    ],
  });
} finally {
  await close(first);
}

const second = await launch();
try {
  await second.page.evaluate(() => {
    window.location.hash = "#/lab";
  });
  await second.page.getByText(TITLE).first().waitFor({ state: "visible", timeout: 20_000 });
  console.log(JSON.stringify({ executable, profile: second.profile, persisted: TITLE }));
} finally {
  await close(second);
}
