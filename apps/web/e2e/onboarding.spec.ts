import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { existsSync, mkdirSync, readFileSync } from "node:fs";

const tags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const shotDir = "/opt/cursor/artifacts/phase2";
mkdirSync(shotDir, { recursive: true });

type Seed = {
  adminEmail: string;
  adminPassword: string;
  emptyEmail: string;
  emptyPassword: string;
  tourEmail: string;
  tourPassword: string;
  tourProjectId: string;
  validToken: string;
  expiredToken: string;
};

const seedPath = "/tmp/phase2-seed.json";
const seed = existsSync(seedPath) ? (JSON.parse(readFileSync(seedPath, "utf8")) as Seed) : null;

async function settle(page: Page, scheme: "light" | "dark") {
  await page.emulateMedia({ colorScheme: scheme });
  if (scheme === "dark") await page.waitForFunction(() => document.documentElement.classList.contains("dark"));
  else await page.waitForFunction(() => !document.documentElement.classList.contains("dark"));
  await page.evaluate(() => document.fonts.ready);
}

async function shot(page: Page, name: string, scheme: "light" | "dark") {
  const width = page.viewportSize()?.width ?? 1440;
  await page.screenshot({ path: `${shotDir}/${name}-${scheme}-${width}.png`, fullPage: true });
  const results = await new AxeBuilder({ page }).withTags(tags).analyze();
  expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
}

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

for (const scheme of ["light", "dark"] as const) {
  test(`sign in ${scheme}`, async ({ page }) => {
    await page.goto("/login");
    await settle(page, scheme);
    await shot(page, "login", scheme);
  });

  test(`register ${scheme}`, async ({ page }) => {
    await page.goto("/register");
    await settle(page, scheme);
    await expect(page.getByRole("heading", { name: "GeeksJA Hub is invite-only" })).toBeVisible();
    await shot(page, "register", scheme);
  });

  test(`forgot password ${scheme}`, async ({ page }) => {
    await page.goto("/forgot-password");
    await settle(page, scheme);
    await shot(page, "forgot-password", scheme);
  });

  test(`reset password ${scheme}`, async ({ page }) => {
    await page.goto("/reset-password?token=preview-token");
    await settle(page, scheme);
    await shot(page, "reset-password", scheme);
  });

  test(`invite accept ${scheme}`, async ({ page }) => {
    test.skip(!seed, "Seed file is not present.");
    if (!seed) return;
    await page.goto(`/invite/${seed.validToken}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.getByLabel("Your name").fill("Dwayne Morgan");
    await page.getByLabel("Create a password").fill("correct-horse-9");
    await page.getByLabel("Confirm password").fill("correct-horse-9");
    await settle(page, scheme);
    await shot(page, "invite-accept", scheme);
  });

  test(`invite expired ${scheme}`, async ({ page }) => {
    test.skip(!seed, "Seed file is not present.");
    if (!seed) return;
    await page.goto(`/invite/${seed.expiredToken}`);
    await expect(page.getByRole("heading", { name: "This invite has expired" })).toBeVisible();
    await settle(page, scheme);
    await shot(page, "invite-expired", scheme);
  });

  test(`empty state ${scheme}`, async ({ page }) => {
    test.skip(!seed, "Seed file is not present.");
    if (!seed) return;
    await signIn(page, seed.emptyEmail, seed.emptyPassword);
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "No projects shared with you yet" })).toBeVisible();
    await settle(page, scheme);
    await shot(page, "empty-state", scheme);
  });

  test(`welcome tour ${scheme}`, async ({ page }) => {
    test.skip(!seed, "Seed file is not present.");
    if (!seed) return;
    await page.addInitScript(() => window.localStorage.removeItem("geeksja-welcome-tour"));
    await signIn(page, seed.tourEmail, seed.tourPassword);
    await page.goto(`/projects/${seed.tourProjectId}`);
    await expect(page.getByRole("dialog")).toBeVisible();
    await settle(page, scheme);
    await shot(page, "welcome-tour", scheme);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();
  });

  test(`invite dialog ${scheme}`, async ({ page }) => {
    test.skip(!seed, "Seed file is not present.");
    if (!seed) return;
    await signIn(page, seed.adminEmail, seed.adminPassword);
    await page.goto("/projects");
    await page.getByRole("button", { name: "Invite people" }).click();
    const dialog = page.getByRole("dialog", { name: "Invite people" });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel("Email address").fill("dwayne.morgan@bluemahoe.com");
    await settle(page, scheme);
    await shot(page, "invite-dialog", scheme);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });
}
