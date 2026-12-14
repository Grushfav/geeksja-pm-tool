import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";

const tags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const paths = ["/", "/login", "/register", "/forgot-password", "/reset-password"];

function shotDir() {
  const preferred = "/opt/cursor/artifacts/phase8";
  try {
    mkdirSync(preferred, { recursive: true });
    return preferred;
  } catch {
    const fallback = "test-results/shots";
    mkdirSync(fallback, { recursive: true });
    return fallback;
  }
}

const shots = shotDir();

async function settle(page: Page, path: string, scheme: "light" | "dark") {
  await page.emulateMedia({ colorScheme: scheme });
  await page.goto(path);
  if (scheme === "dark") await page.waitForFunction(() => document.documentElement.classList.contains("dark"));
  else await page.waitForFunction(() => !document.documentElement.classList.contains("dark"));
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

for (const path of paths) {
  for (const scheme of ["light", "dark"] as const) {
    test(`${path} has no axe violations in ${scheme}`, async ({ page }) => {
      await settle(page, path, scheme);
      const width = page.viewportSize()?.width ?? 1440;
      const name = path === "/" ? "home" : path.slice(1);
      await page.screenshot({ path: `${shots}/${name}-${scheme}-${width}.png`, fullPage: true });
      const results = await new AxeBuilder({ page }).withTags(tags).analyze();
      expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
    });
  }
}

test("releases redirect to sign in before the page renders", async ({ page }) => {
  await page.goto("/releases");
  await expect(page).toHaveURL(/\/login\?next=%2Freleases$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("skip link moves focus to the main content", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to content" });
  await expect(skip).toBeFocused();
  const outline = await skip.evaluate((element) => getComputedStyle(element).outlineStyle);
  expect(outline).not.toBe("none");
  await page.keyboard.press("Enter");
  await expect(page.locator("#content")).toBeFocused();
});

test("shift d and g then p work outside a text field", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "See what GeeksJA is building." })).toBeVisible();
  await page.waitForFunction(() => !document.documentElement.classList.contains("dark"));
  await page.keyboard.press("Shift+D");
  await page.waitForFunction(() => document.documentElement.classList.contains("dark"));
  await page.keyboard.press("g");
  await page.keyboard.press("p");
  await expect(page).toHaveURL(/\/login\?next=%2Fprojects$/);
});

test("command menu opens from the keyboard", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "See what GeeksJA is building." })).toBeVisible();
  await page.keyboard.press("Control+k");
  const menu = page.getByRole("dialog", { name: "Command menu" });
  await expect(menu).toBeVisible();
  await page.getByRole("combobox", { name: "Search or jump to" }).fill("sign");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/login$/);
});
