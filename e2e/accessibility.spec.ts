import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./helpers/test-fixtures";

// Intent: SH-09, DB-11, CL-01 accessibility scans (desktop + 390x844 mobile),
// per-route element-scoped baseline exceptions for pre-existing product/Carbon defects,
// keyboard focus containment/navigation/picker contracts, and mobile horizontal overflow checks.

interface ScopedBaselineException {
  route: string;
  ruleId: string;
  targetPattern: RegExp;
  ref: string;
}

// Per-route, element-scoped pre-existing product/Carbon baseline defects reproduced on main (6f832194).
// Zero axe rules are disabled globally and no wildcard route exemptions exist: any new serious or
// critical wcag2a/wcag2aa violation fails the test immediately.
const BASELINE_EXCEPTIONS: ScopedBaselineException[] = [
  // Home (/)
  {
    route: "/",
    ruleId: "nested-interactive",
    targetPattern: /\.cds--cc--toolbar.*toolbar-control/,
    ref: "SH-09 / Carbon Charts: toolbar role=button wraps inner <button>",
  },
  {
    route: "/",
    ruleId: "color-contrast",
    targetPattern:
      /^(\.text-left|\.v2-nav-group-label > \.truncate|\.v2-nav-item--active > \.truncate|\.v2-table-row-hover:nth-child\(2\) > td:nth-child\(1\) > \.text-\\\[var\\\(--cds-link-primary\\\)\\\]\.hover\\:underline\.cursor-pointer)$/,
    ref: "SH-09: Home sidebar nav, search trigger, and row 2 allocation link cell on main (6f832194)",
  },
  // Dashboards (/dashboards)
  {
    route: "/dashboards",
    ruleId: "select-name",
    targetPattern: /^select:nth-child\([234]\)$/,
    ref: "SH-09: Dashboards catalog filter <select> controls lack accessible labels on main (6f832194)",
  },
  {
    route: "/dashboards",
    ruleId: "color-contrast",
    targetPattern:
      /^(\.flex-1\.text-left|\.v2-nav-group-label > \.truncate|\.v2-nav-item--active > \.truncate|\.v2-table-row-hover:nth-child\([1-5]\) > td:nth-child\(6\) > \.rounded-\\\[10px\\\]\.py-0\\\.5\.text-\\\[10px\\\])$/,
    ref: "SH-09: Dashboards sidebar nav and 5 seeded visibility badges on main (6f832194)",
  },
  // Reports (/reports)
  {
    route: "/reports",
    ruleId: "select-name",
    targetPattern: /h-8:nth-child\([234]\)$/,
    ref: "SH-09: Reports catalog filter <select> controls lack accessible labels on main (6f832194)",
  },
  {
    route: "/reports",
    ruleId: "color-contrast",
    targetPattern:
      /^(\.flex-1\.text-left|\.v2-nav-group-label > \.truncate|\.v2-nav-item--active > \.truncate|\.v2-table-row-hover:nth-child\([12]\) > td:nth-child\(6\) > \.rounded-\\\[10px\\\]\.py-0\\\.5\.text-\\\[10px\\\])$/,
    ref: "SH-09: Reports sidebar nav and 2 seeded visibility badges on main (6f832194)",
  },
  // Settings (/settings)
  {
    route: "/settings",
    ruleId: "color-contrast",
    targetPattern:
      /^(\.text-left|\.v2-nav-group-label > \.truncate|\.v2-nav-item--active > \.truncate|\.mb-3)$/,
    ref: "SH-09: Settings sidebar nav and helper copy contrast on main (6f832194)",
  },
];

function filterUnexpectedViolations(
  routePath: string,
  violations: Awaited<ReturnType<AxeBuilder["analyze"]>>["violations"],
) {
  const unexpected: Array<{ id: string; impact: string; targets: string[] }> = [];
  for (const v of violations) {
    if (v.impact !== "critical" && v.impact !== "serious") continue;
    const unexemptTargets: string[] = [];
    for (const node of v.nodes) {
      const targetStr = node.target.join(" ");
      const isExempt = BASELINE_EXCEPTIONS.some(
        (ex) =>
          ex.route === routePath &&
          ex.ruleId === v.id &&
          ex.targetPattern.test(targetStr),
      );
      if (!isExempt) {
        unexemptTargets.push(targetStr);
      }
    }
    if (unexemptTargets.length > 0) {
      unexpected.push({
        id: v.id,
        impact: v.impact ?? "unknown",
        targets: unexemptTargets,
      });
    }
  }
  return unexpected;
}

test.describe("Accessibility, keyboard focus contracts, and mobile 390x844 layout", () => {
  const routes = [
    { path: "/", name: "Home" },
    { path: "/dashboards", name: "Dashboards" },
    { path: "/reports", name: "Reports" },
    { path: "/settings", name: "Settings" },
  ];

  for (const route of routes) {
    test(`axe wcag2a/wcag2aa scan with per-route element-scoped baseline on ${route.name} (desktop)`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(route.path);
      await expect(page.locator("h1").first()).toBeVisible();
      if (route.path === "/") {
        await expect(page.locator("table tbody tr").first()).toBeVisible({ timeout: 15_000 });
        await expect(page.getByText("Loading…")).toHaveCount(0);
      }

      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa"])
        .analyze();

      const unexpected = filterUnexpectedViolations(route.path, results.violations);
      expect(
        unexpected,
        `Unexpected serious/critical axe violations on ${route.path}: ${JSON.stringify(unexpected, null, 2)}`,
      ).toEqual([]);
    });

    if (route.path !== "/dashboards") {
      test(`mobile 390x844 layout has no horizontal overflow on ${route.name}`, async ({
        page,
      }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto(route.path);
        await expect(page.locator("h1").first()).toBeVisible();
        await expect(page.getByRole("button", { name: /Expand sidebar/i })).toBeVisible();
        if (route.path === "/") {
          await expect(page.locator("table tbody tr").first()).toBeVisible({ timeout: 15_000 });
          await expect(page.getByText("Loading…")).toHaveCount(0);
        }

        const metrics = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        }));
        expect(
          metrics.scrollWidth,
          `Horizontal overflow on ${route.path} at 390x844: scrollWidth=${metrics.scrollWidth} > clientWidth=${metrics.clientWidth}`,
        ).toBeLessThanOrEqual(metrics.clientWidth + 2);

        const h1Box = await page.locator("h1").first().boundingBox();
        expect(h1Box).not.toBeNull();
        expect(h1Box!.x).toBeGreaterThanOrEqual(0);
        expect(h1Box!.x + h1Box!.width).toBeLessThanOrEqual(392);
      });
    }
  }

  test("mobile 390x844 layout has no horizontal overflow on Dashboards (reproduced SH-02 regression)", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/dashboards");
    await expect(page.locator("h1").first()).toBeVisible();
    await expect(page.getByRole("button", { name: /Expand sidebar/i })).toBeVisible();

    test.fail(
      true,
      "Reproduced SH-02 product regression on main (6f832194): /dashboards overflows horizontally (429px > 390px) at mobile viewport.",
    );
    const metrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 2);
  });

  test("keyboard traversal enforces modal focus containment, Escape dismissal, command-palette picker, and filter operability", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/dashboards");
    await expect(page.getByRole("heading", { name: "Dashboards" })).toBeVisible();

    // Tab through top-level focusable controls
    const visitedTags = new Set<string>();
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press("Tab");
      const active = await page.evaluate(() => {
        const el = document.activeElement;
        return el
          ? `${el.tagName}:${el.getAttribute("aria-label") || el.textContent?.trim().slice(0, 24) || ""}`
          : "";
      });
      if (active) visitedTags.add(active);
    }
    expect(visitedTags.size).toBeGreaterThanOrEqual(4);

    // Open Create Dashboard modal via keyboard Enter and assert first/last boundary Tab & Shift+Tab wrap inside dialog
    const createBtn = page.getByRole("button", { name: /Create Dashboard/i });
    await createBtn.focus();
    await page.keyboard.press("Enter");
    const modal = page.locator(".cds--modal.is-visible");
    await expect(modal).toBeVisible();
    const cancelBtn = modal.getByRole("button", { name: "Cancel" });
    await cancelBtn.focus();
    await page.keyboard.press("Tab");
    const wrappedForward = await page.evaluate(() => {
      const el = document.activeElement;
      return Boolean(el && el.closest(".cds--modal.is-visible, [role='dialog']"));
    });
    expect(wrappedForward).toBe(true);

    const closeBtn = modal.getByRole("button", { name: "Close" });
    await closeBtn.focus();
    await page.keyboard.press("Shift+Tab");
    const wrappedBackward = await page.evaluate(() => {
      const el = document.activeElement;
      return Boolean(el && el.closest(".cds--modal.is-visible, [role='dialog']"));
    });
    expect(wrappedBackward).toBe(true);

    await page.keyboard.press("Escape");
    await expect(modal).toBeHidden();

    // Collapsed sidebar toggle via keyboard hides nav group labels
    const collapseBtn = page.getByRole("button", { name: /Collapse sidebar/i });
    await collapseBtn.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: /Expand sidebar/i })).toBeVisible();
    await expect(page.locator(".v2-nav-group-label")).toBeHidden();
    await page.getByRole("button", { name: /Expand sidebar/i }).click();

    // Command palette keyboard shortcut, suggestion filtering, ArrowDown + Enter navigation
    await page.locator("body").click({ position: { x: 640, y: 10 } });
    await page.keyboard.press("/");
    const paletteInput = page.getByPlaceholder(/Search dashboards, reports, pages/i);
    await expect(paletteInput).toBeFocused();
    await paletteInput.fill("Allocations");
    await paletteInput.press("ArrowDown");
    await paletteInput.press("Enter");
    await expect(page).toHaveURL(/\/dashboard\/2$/);

    // R06: Verify filter panel toggles via keyboard (aria-expanded false -> true -> false)
    const toggleFiltersBtn = page.getByRole("button", { name: "Toggle filter options" }).first();
    await expect(toggleFiltersBtn).toHaveAttribute("aria-expanded", "false");
    await toggleFiltersBtn.press("Enter");
    await expect(toggleFiltersBtn).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByLabel("Window")).toBeVisible();
    await toggleFiltersBtn.press("Enter");
    await expect(toggleFiltersBtn).toHaveAttribute("aria-expanded", "false");

    // Reports catalog search filter via keyboard
    await page.goto("/reports");
    const searchInput = page.getByPlaceholder(/Search reports/i);
    await searchInput.focus();
    await page.keyboard.type("Namespace");
    await expect(page.getByText("Namespace Cost Trend")).toBeVisible();

    // R06: Keyboard reachability for Dashboard edit layout & widget tile controls via Tab (no direct focus)
    await page.goto("/dashboard/2");
    await page.getByRole("button", { name: "Edit", exact: true }).press("Enter");
    const saveLayoutBtn = page.getByRole("button", { name: "Save Layout" });
    await expect(saveLayoutBtn).toBeVisible();
    await saveLayoutBtn.focus();
    let reachedDuplicate = false;
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press("Tab");
      const text = await page.evaluate(() => document.activeElement?.textContent?.trim() ?? "");
      if (text === "Duplicate") {
        reachedDuplicate = true;
        break;
      }
    }
    expect(reachedDuplicate, "Expected Duplicate tile action to be reachable via Tab from Save Layout").toBe(true);
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Remove" }).first()).toBeFocused();
    await page.getByRole("button", { name: "Cancel", exact: true }).press("Enter");
    await expect(page.getByRole("button", { name: "Edit", exact: true })).toBeVisible();

    // R06: Keyboard reachability for filter-value suggestion on Report builder via Tab from input
    await page.goto("/report/report-1");
    await page.getByRole("button", { name: /\+ Add Filter Group/i }).press("Enter");
    const filterValInput = page.getByPlaceholder("Value").first();
    await filterValInput.focus();
    await expect(page.getByRole("button", { name: "apps" }).first()).toBeVisible();
    let reachedSuggestion = false;
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press("Tab");
      const text = await page.evaluate(() => document.activeElement?.textContent?.trim() ?? "");
      if (text === "apps") {
        reachedSuggestion = true;
        await page.keyboard.press("Enter");
        break;
      }
    }
    expect(reachedSuggestion, "Expected 'apps' suggestion button to be reachable via Tab from Value input").toBe(true);
    await expect(filterValInput).toHaveValue("apps");
  });

  // R06: Create Dashboard modal Escape restores focus back to the Create Dashboard trigger button
  test("Create Dashboard modal Escape restores focus to trigger button", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/dashboards");
    const createBtn = page.getByRole("button", { name: /Create Dashboard/i });
    await createBtn.focus();
    await page.keyboard.press("Enter");
    const modal = page.locator(".cds--modal.is-visible");
    await expect(modal).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(modal).toBeHidden();
    await expect(createBtn).toBeFocused();
  });

  // R06 / SH-09 reproduced product defect #1: DashboardBuilder Add Widget <Tile onClick> lacks
  // tabIndex/role/keyboard handlers. Setup and Tab traversal run BEFORE test.fail() so only the
  // reachability invariant is covered by the expected-failure marker.
  test("SH-09 (known regression): DashboardBuilder Add Widget tile must be keyboard-reachable", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/dashboard/2");
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    const saveLayoutBtn = page.getByRole("button", { name: "Save Layout" });
    await expect(saveLayoutBtn).toBeVisible();
    await expect(page.getByText("Add Widget").first()).toBeVisible();

    await saveLayoutBtn.focus();
    let reachedAddWidgetTile = false;
    for (let i = 0; i < 20; i++) {
      await page.keyboard.press("Tab");
      const info = await page.evaluate(() => {
        const el = document.activeElement;
        return {
          tag: el?.tagName ?? "",
          text: el?.textContent?.trim() ?? "",
        };
      });
      if (info.tag !== "BODY" && info.tag !== "HTML" && info.text === "Add Widget") {
        reachedAddWidgetTile = true;
        break;
      }
    }

    test.fail(
      true,
      "Reproduced on main (6f832194) in app/components/dashboard-builder.tsx:212: Add Widget <Tile onClick> lacks tabIndex/role/onKeyDown and cannot be reached via Tab",
    );
    expect(reachedAddWidgetTile).toBe(true);
  });

  // R06 / SH-09 reproduced product defect #2: DashboardBuilder widget configuration <Tile onClick>
  // lacks tabIndex/role/keyboard handlers so Configure Widget panel cannot be opened via keyboard.
  test("SH-09 (known regression): DashboardBuilder widget configuration tile must be keyboard-activatable", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/dashboard/2");
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    const saveLayoutBtn = page.getByRole("button", { name: "Save Layout" });
    await expect(saveLayoutBtn).toBeVisible();

    await saveLayoutBtn.focus();
    let openedConfigurePanel = false;
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press("Tab");
      const isTile = await page.evaluate(() => {
        const el = document.activeElement;
        return Boolean(el && el.classList.contains("cds--tile"));
      });
      if (isTile) {
        await page.keyboard.press("Enter");
        openedConfigurePanel = await page
          .getByRole("heading", { name: "Configure Widget" })
          .isVisible();
        if (openedConfigurePanel) break;
      }
    }

    test.fail(
      true,
      "Reproduced on main (6f832194) in app/components/dashboard-builder.tsx:167: widget <Tile onClick> lacks tabIndex/role/onKeyDown and cannot open Configure Widget via keyboard",
    );
    expect(openedConfigurePanel).toBe(true);
  });

  // R06: Reproduce product keyboard bug where .v2-filter-panel--closed leaves collapsed filter
  // selects in the Tab order on main (6f832194) because ScopedView omits inert/display:none.
  test("collapsed filter panel excludes hidden controls from keyboard Tab order (reproduced SH-09 regression)", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/dashboard/2");
    const toggleFiltersBtn = page.getByRole("button", { name: "Toggle filter options" }).first();
    await expect(toggleFiltersBtn).toHaveAttribute("aria-expanded", "false");
    await toggleFiltersBtn.focus();
    await page.keyboard.press("Tab");
    const landedInClosedPanel = await page.evaluate(() =>
      Boolean(document.activeElement?.closest(".v2-filter-panel--closed")),
    );
    test.fail(
      true,
      "SH-09 / R06 product gap on main (6f832194): .v2-filter-panel--closed uses CSS max-height:0 without inert/display:none, leaving hidden filter controls in the Tab path.",
    );
    expect(landedInClosedPanel).toBe(false);
  });
});
