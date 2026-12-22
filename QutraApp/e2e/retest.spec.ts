import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { primePreferences, waitForAppReady } from "./helpers";

/* A finding retested from start to finish: built-in checks saved as
   evidence, run again after the fix, compared line by line, and recorded.
   The checks answer from fixtures that differ between the two runs. */

const URL = "https://app.example.com/";
const WCAG22_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function seed(page: Page, evidence: object[] = []) {
  await page.addInitScript(
    ({ url, evidence }) => {
      const at = Date.parse("2026-11-20T10:00:00Z");
      const set = (name: string, rows: unknown[]) => localStorage.setItem(`contextos.v1.${name}`, JSON.stringify(rows));
      const stamps = { demo: false, createdAt: at, updatedAt: at };
      set("engagements", [
        { id: "eng", title: "Customer portal", kind: "web", purpose: "other", status: "active", clientLabel: "", contacts: [], notes: "", tags: [], scopeId: "sc", ...stamps },
      ]);
      set("authorizationScopes", [
        { id: "sc", engagementId: "eng", ownerLabel: "Example Corp", description: "", allowedTargets: ["example.com"], excludedTargets: [], authorizationRef: "SOW-14", testerAck: true, revision: 2, notes: "", ...stamps },
      ]);
      set("findings", [
        { id: "fnd", engagementId: "eng", title: "HSTS lasts a single day", severity: "medium", status: "mitigated", fingerprint: "manual:fnd", firstSeen: at, lastSeen: at, evidenceIds: evidence.map((row) => (row as { id: string }).id), history: [{ at, to: "mitigated", note: "" }], ...stamps },
      ]);
      set("evidence", evidence.map((row) => ({ engagementId: "eng", findingId: "fnd", capturedAt: at, createdAt: at, ...row })));

      // The second answer of each check is the one after the fix.
      const runs = { http: 0, tls: 0 };
      const http = () => {
        const fixed = runs.http++ > 0;
        return {
          requested: url,
          finalUrl: url,
          status: 200,
          hops: [],
          stopped: null,
          headers: [],
          checks: [
            { id: "https", level: "pass", value: null, notes: [] },
            { id: "hsts", level: fixed ? "pass" : "warn", value: fixed ? "max-age=31536000" : "max-age=86400", notes: fixed ? [] : ["shortMaxAge"] },
            { id: "nosniff", level: "pass", value: "nosniff", notes: [] },
            { id: "server", level: "warn", value: "server: nginx/1.24.0", notes: ["versionDisclosed"] },
          ],
          cookies: [],
          cspDirectives: [],
          counts: { pass: 2, warn: 2, fail: 0, info: 0 },
          checkedAt: at,
        };
      };
      const tls = () => ({
        host: "app.example.com",
        port: 443,
        address: "93.184.215.14",
        protocol: "TLS 1.3",
        cipher: "TLS13_AES_256_GCM_SHA384",
        alpn: "h2",
        trusted: true,
        trustError: null,
        nameMatches: true,
        protocols: [{ version: "TLS 1.3", supported: true, cipher: "TLS13_AES_256_GCM_SHA384" }],
        chain: [],
        daysLeft: 80 - 11 * runs.tls++,
        warnings: [],
        checkedAt: at,
      });
      Object.assign(window, {
        __QUTRA_BUILTIN_FIXTURES__: { builtin_http: http, builtin_tls: tls },
        __QUTRA_COMPLETE_ONCE__: () =>
          JSON.stringify({
            sentences: [
              { text: "Before the fix, HSTS was sent with max-age=86400.", cites: ["E1"] },
              { text: "After the fix, it is sent with max-age=31536000.", cites: ["E3"] },
              { text: "The server was moved to nginx 1.27.0.", cites: ["E3"] },
            ],
          }),
      });
    },
    { url: URL, evidence },
  );
}

/** Run a built-in tool and save its result, the way a tester collects evidence. */
async function saveCheck(page: Page, tool: string, field: string, target: string, run: string) {
  const tile = page.getByTestId("builtin-tool").filter({ hasText: tool });
  await tile.click();
  const panel = page.getByTestId("builtin-bench").locator(".bt-tool");
  await panel.getByLabel(field).fill(target);
  await panel.getByRole("button", { name: run, exact: true }).click();
  await panel.getByRole("button", { name: "Save to investigation" }).click();
  await expect(panel.getByRole("button", { name: "Saved" })).toBeVisible();
}

/** Move inside the app: a page load would seed the records again. */
async function openFinding(page: Page) {
  await page.evaluate(() => {
    location.hash = "#/lab?e=eng&view=findings&item=fnd";
  });
  const record = page.locator(".lab-record");
  await expect(record.getByRole("heading", { name: "HSTS lasts a single day" })).toBeVisible();
  return record;
}

async function violations(page: Page) {
  const scan = await new AxeBuilder({ page }).include("dialog.retest-dialog").withTags(WCAG22_AA).analyze();
  return scan.violations.map((violation) => ({ id: violation.id, nodes: violation.nodes.map((node) => node.failureSummary) }));
}

test("checks run again, are compared, and the outcome changes the finding", async ({ page }) => {
  await primePreferences(page, { privateToolsEnabled: true });
  await seed(page);
  await page.goto("/#/tools");
  await waitForAppReady(page);
  await saveCheck(page, "HTTP security analyzer", "Address (URL)", URL, "Analyse");
  await saveCheck(page, "TLS certificate inspector", "Host and port", "app.example.com", "Inspect");

  const record = await openFinding(page);
  await record.getByRole("tab", { name: "Evidence" }).click();
  const attach = record.getByRole("combobox");
  await attach.selectOption({ label: `HTTP · ${URL}` });
  await attach.selectOption({ label: "TLS · app.example.com:443" });

  await record.getByRole("button", { name: "Retest" }).click();
  const dialog = page.getByRole("dialog", { name: "Retest" });
  await expect(dialog.getByTestId("retest-check")).toHaveCount(2);
  await dialog.getByRole("button", { name: "Run checks again" }).click();

  const http = dialog.getByRole("region", { name: `Before and after: HTTP · ${URL}` });
  await expect(http).toContainText("Lines added: 1, removed: 1");
  await expect(http).toContainText("max-age=86400");
  await expect(http).toContainText("max-age=31536000");
  // The day count differs on every run: said so, and still shown.
  await expect(dialog.getByTestId("retest-check").first()).toContainText(`Before: E1 HTTP · ${URL}`);
  const tls = dialog.getByRole("region", { name: "Before and after: TLS · app.example.com" });
  await expect(tls.getByText("changes every run")).toHaveCount(2);

  await dialog.getByRole("radio", { name: /^Fixed/ }).check();
  await dialog.getByRole("button", { name: "Draft the note with Qutra" }).click();
  const draft = dialog.getByTestId("retest-note-draft");
  await expect(draft).toContainText("1.27.0 does not appear in the evidence it cites.");
  await expect(draft.getByRole("button", { name: "Use as the note" })).toBeDisabled();
  await draft.getByRole("button", { name: "Remove this sentence" }).last().click();
  await draft.getByRole("button", { name: "Use as the note" }).click();
  await expect(dialog.getByRole("textbox", { name: "Note" })).toHaveValue(/max-age=31536000\.$/);
  await dialog.getByRole("heading", { name: "HSTS lasts a single day" }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/retest-panel.png" });

  // Closed half-way, by keyboard, and opened again: nothing is lost or sent twice.
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await record.getByRole("button", { name: "Retest" }).press("Enter");
  await expect(dialog.getByText(/not recorded yet/)).toBeVisible();
  await expect(http).toContainText("Lines added: 1, removed: 1");
  await expect(dialog.getByRole("radio", { name: /^Fixed/ })).toBeChecked();
  await expect(dialog.getByRole("textbox", { name: "Note" })).toHaveValue(/max-age=31536000\.$/);

  await dialog.getByRole("button", { name: "Record retest" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Retest recorded: Fixed", { exact: true })).toBeVisible();
  await record.getByRole("tab", { name: "History" }).click();
  await expect(record.getByRole("listitem").filter({ hasText: "retest: fixed" })).toContainText("Mitigated → Verified");
  await record.getByRole("tab", { name: "Evidence" }).click();
  await expect(record.locator(".lab-evidence-row")).toHaveCount(4);

  await page.evaluate(() => {
    location.hash = "#/lab?e=eng&view=report";
  });
  const preview = page.getByTestId("lab-report-preview");
  await expect(preview).toContainText("## Retest results");
  await expect(preview).toContainText(`- **Before:** E1 · HTTP · ${URL} · SHA-256 `);
  await expect(preview).toContainText(/- \*\*After:\*\* E3 · HTTP · \S+ · \d{4}-\d{2}-\d{2} · SHA-256 [0-9a-f]{64}; E4 · TLS/);
});

test("evidence that cannot run again is retested by hand", async ({ page }) => {
  await primePreferences(page, { privateToolsEnabled: true });
  await seed(page, [{ id: "ev-note", kind: "text", title: "Header seen in the proxy", content: "Strict-Transport-Security: max-age=86400", source: "manual" }]);
  await page.goto("/#/tools");
  await waitForAppReady(page);
  const record = await openFinding(page);
  await record.getByRole("button", { name: "Retest" }).click();
  const dialog = page.getByRole("dialog", { name: "Retest" });

  await expect(dialog.getByRole("button", { name: "Run checks again" })).toHaveCount(0);
  await expect(dialog.getByTestId("retest-manual")).toContainText("Nothing records what produced it.");
  await dialog.getByRole("textbox", { name: "New evidence" }).fill("Strict-Transport-Security: max-age=86400");
  await dialog.getByRole("button", { name: "Attach as evidence" }).click();
  await expect(dialog.getByText(/^E2 Retest evidence · \d{4}-\d{2}-\d{2}$/)).toBeVisible();
  await dialog.getByRole("radio", { name: /^Not fixed/ }).check();
  await dialog.getByRole("button", { name: "Record retest" }).click();
  await expect(dialog).toBeHidden();

  await record.getByRole("tab", { name: "History" }).click();
  await expect(record.getByRole("listitem").filter({ hasText: "retest: not fixed" })).toContainText("Mitigated → Reopened");

  // The wrong outcome was recorded: it is corrected, and the history shows both.
  await record.getByRole("button", { name: "Retest" }).click();
  await dialog.getByRole("button", { name: "Correct" }).click();
  await dialog.getByRole("group", { name: "Correct the last retest" }).getByRole("radio", { name: /^Partly fixed/ }).check();
  await dialog.getByRole("button", { name: "Save correction" }).click();
  await expect(page.getByText("Retest corrected: Partly fixed", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(record.getByRole("listitem").filter({ hasText: "retest corrected: partly fixed" })).toContainText("Reopened → In progress");
});

for (const [packId, themeMode] of [
  ["hud", "light"],
  ["hud", "dark"],
  ["highContrast", "dark"],
] as const) {
  test(`the panel with a diff meets WCAG 2.2 AA (${packId} ${themeMode})`, async ({ page }) => {
    await primePreferences(page, { privateToolsEnabled: true, theme: "system", packId, themeMode, material: "none", highContrast: packId === "highContrast", reduceMotion: true });
    await seed(page, [
      { id: "ev-tls", kind: "text", title: "TLS · app.example.com:443", content: "TLS · app.example.com:443 (93.184.215.14)\nDays left: 91", source: "builtin:tls", check: { tool: "tls", target: "app.example.com", scopeRevision: 1 } },
      { id: "ev-out", kind: "text", title: "HTTP · https://other.test/", content: "HTTP", source: "builtin:http", check: { tool: "http", target: "https://other.test/", scopeRevision: 2 } },
    ]);
    await page.goto("/#/tools");
    await waitForAppReady(page);
    const record = await openFinding(page);
    await record.getByRole("button", { name: "Retest" }).click();
    const dialog = page.getByRole("dialog", { name: "Retest" });
    await dialog.getByRole("button", { name: "Run checks again" }).click();
    await expect(dialog.getByTestId("retest-diff")).toBeVisible();
    await expect(dialog.getByText("Refused", { exact: true })).toBeVisible();
    expect(await violations(page)).toEqual([]);
    // Only the body scrolls: the title and the actions stay in place, on a tall window too.
    for (const height of [700, 1080]) {
      await page.setViewportSize({ width: 1440, height });
      expect(await dialog.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);
    }
  });
}
