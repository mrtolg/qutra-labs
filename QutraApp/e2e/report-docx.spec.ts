import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test, type Download, type Page } from "@playwright/test";
import { shotPath, waitForAppReady } from "./helpers";
import { englishDemo, seedLivedIn } from "./seedLivedIn";

/* The client report as a Word document, exported from the Report view of the
   lived-in demo's customer portal. The file is read back in the page: the
   archive by the tests' own ZIP reader, each part by the browser's XML
   parser. */

const ADMIN = `$ curl -i https://portal.example.com/admin
HTTP/1.1 200 OK
Server: nginx/1.24.0
Content-Type: text/html; charset=utf-8
Cache-Control: no-store

<title>Portal administration</title>
<table id="users"><tr><td>admin</td><td>Administrator</td></tr>
<tr><td>j.meyer</td><td>Support</td></tr></table>`;
const TLS = `api.example.com:443
Protocol       TLSv1.2
Subject        CN=api.example.com
Issuer         CN=Example Issuing CA 2
Not before     2025-09-14 00:00:00 UTC
Not after      2026-09-14 23:59:59 UTC
Verification   certificate has expired`;
// Colour codes, as a scanner prints them: XML cannot hold the escape character.
const LISTING = `$ curl -s https://portal.example.com/uploads/
\u001b[1mIndex of /uploads/\u001b[0m
2026-08/            12-Aug-2026 09:14       -
contracts/          02-Sep-2026 16:40       -
backup-portal.zip   28-Aug-2026 02:00     48M`;

interface Captured {
  text: string;
  sha256: string;
}
const captured = (text: string): Captured => ({ text, sha256: createHash("sha256").update(text).digest("hex") });

/** What the demo's three portal findings say, and the evidence for each. */
function seedPortalReport(page: Page) {
  return page.addInitScript(
    ({ ADMIN, TLS, LISTING }) => {
      const K = "contextos.v1.";
      const read = (name: string): Record<string, unknown>[] => JSON.parse(localStorage.getItem(K + name) ?? "[]");
      const write = (name: string, rows: unknown[]) => localStorage.setItem(K + name, JSON.stringify(rows));
      const at = Date.now() - 3_600_000;
      const details: Record<string, Record<string, unknown>> = {
        f1: {
          evidenceIds: ["ev-admin"],
          status: "confirmed",
          confidence: "high",
          affectedTargets: ["portal.example.com"],
          location: "https://portal.example.com/admin",
          cwe: ["CWE-306"],
          cvssScore: 9.1,
          cvssVector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:N",
          cvssVersion: "3.1",
          description:
            "The administration page at /admin answers 200 OK without a session cookie. Anyone who knows the address can open it and read the list of user accounts.",
          impact: "An outsider can see every account name and role, and can use the page's forms to change them.",
          reproduction: "1. Open a private browser window.\n2. Go to https://portal.example.com/admin.\n3. The user table loads without a login.",
          remediation:
            "Require an authenticated administrator session on every path below /admin, and check the role on the server for each request.\nUntil then, limit the path to the office network.",
          references: ["https://owasp.org/Top10/A01_2021-Broken_Access_Control/", "https://cwe.mitre.org/data/definitions/306.html"],
        },
        f2: {
          evidenceIds: ["ev-tls"],
          confidence: "high",
          affectedTargets: ["api.example.com"],
          description: "The certificate api.example.com presents expired on 14 September 2026.",
          impact:
            "Browsers and API clients refuse the connection or show a warning. Staff who learn to accept the warning will also accept an attacker's certificate.",
          remediation: "Renew the certificate and automate its renewal. Alert when fewer than 21 days remain.",
          cwe: ["CWE-298"],
        },
        f3: {
          evidenceIds: ["ev-list"],
          affectedTargets: ["portal.example.com"],
          location: "https://portal.example.com/uploads/",
          description: "The web server lists the contents of /uploads/, which holds customer contracts and a backup archive.",
          impact: "A visitor can find and download files that were never linked from the site.",
          remediation: "Turn directory listing off, move the backup out of the web root, and review who downloaded it.",
          cwe: ["CWE-548"],
        },
      };
      write("findings", read("findings").map((row) => ({ ...row, ...details[String(row.id)] })));
      write(
        "engagements",
        read("engagements").map((row) => (row.id === "e-web" ? { ...row, clientLabel: "Example Ltd", startAt: at - 5 * 86_400_000, endAt: at } : row)),
      );
      const evidence = (id: string, findingId: string, title: string, { text, sha256 }: Captured, source: string) => ({
        id,
        findingId,
        engagementId: "e-web",
        kind: "text",
        title,
        content: text,
        sha256,
        path: "",
        capturedAt: at,
        source,
        sensitivity: "normal",
        includeInReport: true,
        demo: false,
        createdAt: at,
      });
      write("evidence", [
        evidence("ev-admin", "f1", "GET /admin without a session", ADMIN, "manual"),
        evidence("ev-tls", "f2", "TLS check of api.example.com", TLS, "builtin:tls"),
        evidence("ev-list", "f3", "Listing of /uploads/", LISTING, "run:run-portal-2 (stdout)"),
      ]);
    },
    { ADMIN: captured(ADMIN), TLS: captured(TLS), LISTING: captured(LISTING) },
  );
}

async function openReport(page: Page) {
  await seedLivedIn(page);
  await englishDemo(page);
  await seedPortalReport(page);
  await page.goto("/#/lab?e=e-web&view=report");
  await waitForAppReady(page);
  return page.locator("main");
}

/** Each part of the archive as text, after the browser parsed it as XML. */
async function readDocument(page: Page, download: Download) {
  const bytes = [...readFileSync(await download.path())];
  return page.evaluate(async (data) => {
    const { readZip } = (await import(/* @vite-ignore */ `${location.origin}/src/test/readZip.ts`)) as typeof import("../src/test/readZip");
    const archive = new Uint8Array(data);
    const parts = readZip(archive).map(({ name, data }) => {
      const xml = new TextDecoder().decode(data);
      const doc = new DOMParser().parseFromString(xml, "application/xml");
      if (doc.querySelector("parsererror")) throw new Error(`${name} is not well-formed`);
      const lines = [...doc.getElementsByTagName("w:p")].map((p) => p.textContent ?? "");
      return [name, lines.join("\n")] as const;
    });
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", archive));
    return { parts: Object.fromEntries(parts), sha256: [...digest].map((b) => b.toString(16).padStart(2, "0")).join("") };
  }, bytes);
}

test("the report exports as a Word document with its summary, findings and evidence", async ({ page }) => {
  const main = await openReport(page);
  await main.getByRole("textbox", { name: "Summary text" }).fill(
    "The customer portal can be administered by anyone who knows one address. That is the first thing to fix.\nTwo smaller problems, an expired certificate and an open file listing, can be closed in a day.",
  );
  await main.getByRole("textbox", { name: "Prepared by" }).fill("A. Tester");
  // What goes in is said before anything is written.
  await expect(main.getByRole("status").filter({ hasText: "3 of 3 findings are in the report." })).toContainText(
    "Evidence in the appendix, each with its SHA-256: 3.",
  );

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    main.getByRole("button", { name: "Export Word document" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^qutra-report-customer-portal-login-review-\d{4}-\d{2}-\d{2}\.docx$/);
  await download.saveAs("test-results/report-docx/sample-report.docx");

  const { parts, sha256 } = await readDocument(page, download);
  expect(Object.keys(parts)[0]).toBe("[Content_Types].xml");
  const text = parts["word/document.xml"]!;
  for (const line of [
    "Investigation report\nCustomer portal login review\nExample Ltd",
    "Prepared by: A. Tester",
    "That is the first thing to fix.",
    "portal.example.com, api.example.com",
    "■■■■  Critical",
    "E1 · GET /admin without a session",
    captured(ADMIN).sha256,
    '<tr><td>j.meyer</td><td>Support</td></tr></table>',
    "\uFFFD[1mIndex of /uploads/",
  ]) {
    expect(text).toContain(line);
  }
  // Findings come most severe first.
  expect(text.indexOf("Admin panel exposed")).toBeLessThan(text.indexOf("Expired TLS certificate"));

  // The saved report names its format and the hash of the file itself.
  const row = main.getByRole("listitem").filter({ hasText: "SHA-256" });
  await expect(row).toContainText("Word");
  await expect(row.locator("code")).toHaveAttribute("title", sha256);
  await page.screenshot({ path: shotPath("report-docx.png"), fullPage: true });
});

test("a drafted summary is settled sentence by sentence before the report uses it", async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { __QUTRA_COMPLETE_ONCE__: () => string }).__QUTRA_COMPLETE_ONCE__ = () =>
      JSON.stringify({
        sentences: [
          { text: "Anyone can open the portal's administration page and read its user accounts.", cites: ["F1"] },
          { text: "The API's certificate has expired, so clients refuse to connect.", cites: ["F2"] },
          { text: "The portal runs nginx 1.18.0, which is out of date.", cites: ["F1", "F3"] },
        ],
      });
  });
  const main = await openReport(page);
  await main.getByRole("button", { name: "Draft with Qutra" }).click();

  const draft = main.getByRole("group", { name: /^Drafted by fixture/ });
  await expect(draft.getByText("“1.18.0” is not in the findings it cites.")).toBeVisible();
  const use = draft.getByRole("button", { name: "Use these sentences" });
  await expect(use).toBeDisabled();
  await page.screenshot({ path: shotPath("report-summary-draft.png"), fullPage: true });

  // The draft waits while the tester looks something up elsewhere.
  await draft.getByRole("button", { name: "Remove: Sentence 3" }).click();
  await page.goto("/#/lab?e=e-web&view=findings");
  await expect(draft).toBeHidden();
  await page.goto("/#/lab?e=e-web&view=report");
  await use.click();
  const summary = main.getByRole("textbox", { name: "Summary text" });
  await expect(summary).toBeFocused();
  await expect(summary).toHaveValue(/refuse to connect\.$/);
  await expect(main.getByTestId("lab-report-preview")).toContainText("Anyone can open the portal's administration page");

  // Saved with the investigation, not with the page.
  await page.goto("/#/overview");
  await page.goto("/#/lab?e=e-web&view=report");
  await expect(summary).toHaveValue(/refuse to connect\.$/);
});

test("findings without evidence are named, linked and asked about before the export", async ({ page }) => {
  await seedLivedIn(page);
  await englishDemo(page);
  await page.goto("/#/lab?e=e-web&view=report");
  await waitForAppReady(page);
  const main = page.locator("main");
  await expect(main.getByText("0 of 3 findings are in the report.")).toBeVisible();
  await expect(main.getByText("3 left out because no evidence is linked to them.")).toBeVisible();
  await page.screenshot({ path: shotPath("report-left-out.png") });

  let downloads = 0;
  page.on("download", () => (downloads += 1));
  await main.getByRole("button", { name: "Export Word document" }).click();
  const question = page.getByRole("dialog", { name: "Export without 3 finding(s)?" });
  await expect(question).toContainText("no evidence is linked to them");
  await page.screenshot({ path: shotPath("report-left-out-question.png") });
  await question.getByRole("button", { name: "Cancel" }).click();
  await expect(main.getByText("No report has been made yet.")).toBeVisible();
  expect(downloads).toBe(0);

  await main.getByRole("link", { name: "Directory listing enabled" }).click();
  await expect(page).toHaveURL(/view=findings&item=f3/);
});
