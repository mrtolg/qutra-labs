import { expect, test } from "@playwright/test";
import { loadDemo, primePreferences } from "./helpers";

/* ============================================================
   Command Palette.

   A command that appears to succeed while doing nothing is worse than a
   missing one, so this asserts the real outcome: a dialog that opens, not
   just that navigation happened.
   ============================================================ */

async function openPalette(page: import("@playwright/test").Page) {
  // Via the top bar's Search rather than Ctrl+K: the shortcut depends on where
  // focus landed after navigation, which made this flaky for no useful reason.
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
}

test.describe("command palette", () => {
  test("New investigation opens the naming dialog", async ({ page }) => {
    await primePreferences(page);
    await page.goto("/#/overview");

    await openPalette(page);
    await page.getByRole("option", { name: /New investigation/i }).first().click();

    await expect(page).toHaveURL(/#\/lab\?new=1/);
    await expect(page.getByRole("dialog", { name: "New investigation" })).toBeVisible();
  });

  test("lists nothing for the hidden project, file and GitHub pages", async ({ page }) => {
    await primePreferences(page);
    await loadDemo(page);

    await openPalette(page);
    await page.getByRole("combobox").fill("qutra-labs repo");
    await expect(page.getByRole("option", { name: /qutra-labs repo/ })).toHaveCount(0);
    await page.getByRole("combobox").fill("projects");
    await expect(page.getByRole("option", { name: /^Projects/ })).toHaveCount(0);
  });
});

/* ============================================================
   The palette is the navigation (docs/design/shell-spec.md §4).

   Enumerated from the palette itself, not from a list in this file, so a
   target added to the registry is opened here without anyone remembering to
   add it. `commands.test.ts` proves the registry covers every route, Lab
   view and Settings section; this proves each entry actually gets there.
   ============================================================ */

function hashLocation(url: string) {
  const hash = new URL(url).hash.replace(/^#/, "");
  const [path, search = ""] = hash.split("?");
  return { path, params: new URLSearchParams(search) };
}

test.describe("command palette coverage", () => {
  test("every place it lists opens from it", async ({ page }) => {
    test.setTimeout(90_000);
    await primePreferences(page);
    await loadDemo(page);

    await openPalette(page);
    const ids = await page
      .locator('[role="option"][data-command-id^="nav:"]:not([data-group="recent"])')
      .evaluateAll((els) => els.map((el) => el.getAttribute("data-command-id")!));
    await page.keyboard.press("Escape");
    // 5 destinations, 7 investigation sections and 5 Tools sections at the
    // time of writing (Settings is no longer a route, see below); the
    // floor guards against the list silently emptying.
    expect(ids.length).toBeGreaterThanOrEqual(13);

    for (const id of ids) {
      await openPalette(page);
      await page
        .locator(`[data-command-id="${id}"]:not([data-group="recent"])`)
        .click();
      await expect(page.getByRole("dialog")).toHaveCount(0);

      const want = hashLocation(`http://x/#${id.slice("nav:".length)}`);
      await expect
        .poll(() => hashLocation(page.url()).path, { message: id })
        .toBe(want.path);
      const got = hashLocation(page.url()).params;
      for (const [key, value] of want.params) {
        expect(got.get(key), `${id}: ${key}`).toBe(value);
      }
    }
  });

  test("every Settings section it lists opens the Settings window there", async ({ page }) => {
    test.setTimeout(90_000);
    await primePreferences(page);
    await loadDemo(page);
    await page.goto("/#/overview");

    await openPalette(page);
    const sections = await page
      .locator('[role="option"][data-command-id^="settings:"]:not([data-group="recent"])')
      .evaluateAll((els) =>
        els.map((el) => ({
          id: el.getAttribute("data-command-id")!,
          label: el.querySelector(".truncate")?.textContent ?? "",
        })),
      );
    await page.keyboard.press("Escape");
    // 12 sections at the time of writing.
    expect(sections.length).toBeGreaterThanOrEqual(12);

    for (const { id, label } of sections) {
      await openPalette(page);
      await page.locator(`[data-command-id="${id}"]:not([data-group="recent"])`).click();
      const settings = page.getByRole("dialog", { name: "Settings" });
      await expect(settings, id).toBeVisible();
      await expect(settings.getByRole("heading", { name: label, exact: true }), id).toBeVisible();
      // A window over the surface, not a route.
      await expect(page).toHaveURL(/#\/overview$/);
      await page.keyboard.press("Escape");
      await expect(settings, id).toHaveCount(0);
    }
  });

  test("the search field has a label that stays visible", async ({ page }) => {
    await primePreferences(page);
    await page.goto("/#/overview");
    await openPalette(page);

    const field = page.getByLabel("Search pages, settings and commands");
    await expect(field).toBeFocused();
    await field.fill("privacy");
    await expect(
      page.getByText("Search pages, settings and commands", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("option", { name: /Privacy/ }).first(),
    ).toBeVisible();
  });

  test("New investigation asks for a name, then opens the new investigation", async ({ page }) => {
    await primePreferences(page);
    await page.goto("/#/overview");

    await openPalette(page);
    await page.getByRole("option", { name: /New investigation/ }).first().click();

    await expect(page).toHaveURL(/#\/lab\?new=1$/);
    const dialog = page.getByRole("dialog", { name: "New investigation" });
    await dialog.getByLabel("Name", { exact: true }).fill("Palette engagement");
    await dialog.getByRole("button", { name: "Create" }).click();
    await expect(page).toHaveURL(/#\/lab\?e=[^&]+&view=overview$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Palette engagement" }),
    ).toBeVisible();
  });

  test("New terminal in the browser build lands on Work's honest state", async ({
    page,
  }) => {
    await primePreferences(page);
    await page.goto("/#/overview");

    await openPalette(page);
    await page.getByRole("option", { name: /New terminal/ }).first().click();

    await expect(page).toHaveURL(/#\/terminal$/);
    await expect(page.getByTestId("terminal-native-required")).toBeVisible();
  });
});
