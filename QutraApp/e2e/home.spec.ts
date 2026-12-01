import { expect, test } from "@playwright/test";
import { primePreferences, waitForAppReady } from "./helpers";
import { seedLivedIn } from "./seedLivedIn";

const HUD = { theme: "system", packId: "hud", themeMode: "dark", material: "none" };

/* Spec 2026-10-07 §5.2: Home opens with what to investigate, by kind, with a
   terminal and Qutra beside it; the old greeting is gone. */
test("Home starts a new investigation by kind", async ({ page }) => {
  await primePreferences(page, HUD);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/overview");
  await waitForAppReady(page);

  const main = page.locator("main");
  await expect(main.getByText(/Good (morning|afternoon|evening)/)).toHaveCount(0);
  const start = main.getByRole("region", { name: "New investigation" });
  await expect(start.getByRole("button")).toHaveText([
    "File",
    "Web application",
    "Host or network",
    "PCAP",
    "Forensics",
    "New terminal",
    "Ask Qutra",
  ]);

  await start.getByRole("button", { name: "PCAP" }).click();
  // Nothing is made before the user names it.
  await expect(page).toHaveURL(/#\/lab\?new=1&kind=pcap$/);
  const dialog = page.getByRole("dialog", { name: "New investigation" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("What are you investigating?")).toHaveValue("pcap");
});

test("Home shows one row per investigation and no project to resume", async ({ page }) => {
  await seedLivedIn(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/overview");
  await waitForAppReady(page);

  const main = page.locator("main");
  await expect(main.locator(".home-wrap")).toBeVisible();
  await expect(main.locator('a[href*="/workspaces"]')).toHaveCount(0);
  await expect(main.locator("#home-resume")).toHaveCount(0);

  const titles = await main.locator(".home-attn__where").allInnerTexts();
  expect(titles.length).toBeGreaterThan(0);
  expect(new Set(titles).size).toBe(titles.length);

  const counts = await main.locator(".home-brief__stats dd").allInnerTexts();
  expect(counts.length).toBeGreaterThan(0);
  for (const count of counts) expect(count).toMatch(/^(0|[1-9]\d*)$/);
});
