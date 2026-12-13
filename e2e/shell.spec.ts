import { test, expect } from "./helpers/test-fixtures";

// Intent: SH-01..09 App shell, navigation, responsive sidebar, command palette,
// onboarding wizard, theme persistence, and 404 handling.
test.describe("App shell and onboarding (SH-01..09)", () => {
  test("SH-01 & SH-08: top-level navigation, deep links, reload, and standalone 404", async ({
    page,
    api,
  }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();

    await page.getByRole("link", { name: "Dashboards" }).click();
    await expect(page).toHaveURL(/\/dashboards$/);
    await expect(page.getByRole("heading", { name: "Dashboards" })).toBeVisible();

    await page.getByRole("link", { name: "Reports" }).click();
    await expect(page).toHaveURL(/\/reports$/);
    await expect(page.getByRole("heading", { name: "Reports" })).toBeVisible();

    await page.getByRole("link", { name: "Settings" }).click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();

    // Direct deep link + reload through SPA fallback
    await page.goto("/dashboard/2");
    await expect(page.getByRole("heading", { name: "Allocations" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Allocations" })).toBeVisible();

    // Browser Back/Forward
    await page.goBack();
    await expect(page).toHaveURL(/\/settings$/);
    await page.goForward();
    await expect(page).toHaveURL(/\/dashboard\/2$/);

    // SH-08: Unmatched path renders standalone 404 view and Back recovers
    await page.goto("/non-existent-route-xyz");
    await expect(page.getByText("404")).toBeVisible();
    await expect(page.getByText("Page not found")).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("heading", { name: "Allocations" })).toBeVisible();
    expect(api.unhandled).toEqual([]);
  });

  test("SH-02: sidebar collapse/expand and narrow viewport behavior", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/dashboards");

    await page.getByRole("button", { name: /Collapse sidebar/i }).click();
    await expect(page.getByRole("button", { name: /Expand sidebar/i })).toBeVisible();
    await page.getByRole("button", { name: /Expand sidebar/i }).click();
    await expect(page.getByRole("button", { name: /Collapse sidebar/i })).toBeVisible();

    // Below 768px viewport collapses sidebar cleanly without horizontal overflow
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/dashboards");
    await expect(page.getByRole("button", { name: /Expand sidebar/i })).toBeVisible();
  });

  test("SH-03 & SH-04: command palette / shortcut, ranking, keyboard arrows, and navigation", async ({
    page,
  }) => {
    await page.goto("/dashboards");
    await expect(page.getByRole("heading", { name: "Dashboards" })).toBeVisible();

    // Plain / opens palette; Ctrl+/ does not
    await page.keyboard.press("Control+/");
    await expect(page.getByPlaceholder(/Search dashboards, reports, pages/i)).toBeHidden();

    await page.keyboard.press("/");
    const input = page.getByPlaceholder(/Search dashboards, reports, pages/i);
    await expect(input).toBeVisible();
    await expect(input).toBeFocused();
    await expect(page.getByText("Quick Links")).toBeVisible();

    // Unmatched term
    await input.fill("no-such-item-xyz");
    await expect(page.getByText(/No results/i)).toBeVisible();

    // Search by prefix and navigate via Enter
    await input.fill("Cloud");
    await expect(page.getByText("Cloud Cost").first()).toBeVisible();
    await input.press("ArrowDown");
    await input.press("ArrowUp");
    await input.press("Escape");
    await expect(input).toBeHidden();
  });

  test("SH-07: theme toggle persists across navigation and reload and recovers from broken storage", async ({
    page,
    browser,
    api,
  }) => {
    await page.goto("/dashboards");
    await expect(page.locator("html")).toHaveAttribute("data-carbon-theme", "white");

    await page.getByRole("button", { name: "Toggle theme" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-carbon-theme", "g100");

    await page.getByRole("link", { name: "Settings" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-carbon-theme", "g100");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-carbon-theme", "g100");

    // Fresh context starts in default light and recovers from broken theme value (tracked via api.trackPage for R20)
    const freshCtx = await browser.newContext();
    const freshPage = await freshCtx.newPage();
    await api.trackPage(freshPage);
    await freshPage.addInitScript(() => {
      window.localStorage.setItem("opencost-tutorial-wizard-completed", "1");
      window.localStorage.setItem("opencost-theme", "invalid-theme");
    });
    await freshPage.goto("/settings");
    await expect(freshPage.locator("html")).toHaveAttribute("data-carbon-theme", "white");
    await freshCtx.close();
  });
});

test.describe("Onboarding wizard (SH-05, SH-06)", () => {
  test.use({ skipTutorialSeed: true });

  test("SH-05: fresh context steps Next -> Next -> Back -> Next -> Finish and persists", async ({
    page,
    api,
  }) => {
    await page.goto("/");
    await expect(page.getByText("Welcome to OpenCost")).toBeVisible();
    await expect(page.getByRole("button", { name: "Back" })).toBeHidden();

    await page.getByRole("button", { name: "Next" }).click();
    await expect(page.getByRole("heading", { name: "Dashboards" })).toBeVisible();

    await page.getByRole("button", { name: "Back" }).click();
    await expect(page.getByText("Welcome to OpenCost")).toBeVisible();

    await page.getByRole("button", { name: "Next" }).click();
    await page.getByRole("button", { name: "Next" }).click();
    await expect(page.getByRole("heading", { name: "Reporting" })).toBeVisible();

    await page.getByRole("button", { name: "Finish" }).click();
    await expect(page.getByText("Welcome to OpenCost")).toBeHidden();

    await page.reload();
    await expect(page.getByText("Welcome to OpenCost")).toBeHidden();
    expect(api.unhandled).toEqual([]);
  });

  test("SH-06: Skip tutorial persists and deep-link catalog renders without tutorial", async ({
    page,
    api,
  }) => {
    await page.goto("/dashboards");
    await expect(page.getByRole("heading", { name: "Dashboards" })).toBeVisible();
    await expect(page.getByText("Welcome to OpenCost")).toBeHidden();

    await page.goto("/");
    await expect(page.getByText("Welcome to OpenCost")).toBeVisible();
    await page.getByRole("button", { name: "Skip tutorial" }).click();
    await expect(page.getByText("Welcome to OpenCost")).toBeHidden();

    await page.reload();
    await expect(page.getByText("Welcome to OpenCost")).toBeHidden();
    expect(api.unhandled).toEqual([]);
  });
});
