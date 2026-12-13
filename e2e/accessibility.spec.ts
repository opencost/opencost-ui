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
      /^(\.text-left|\.v2-nav-group-label > \.truncate|\.v2-nav-item--active > \.truncate|\.v2-table-row-hover:nth-child\(\d+\) > td:nth-child\(1\))/,
    ref: "SH-09: Home sidebar nav, search trigger, and allocation link contrast on main (6f832194)",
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
      /^(\.flex-1\.text-left|\.v2-nav-group-label > \.truncate|\.v2-nav-item--active > \.truncate|\.v2-table-row-hover:nth-child\(\d+\) > td:nth-child\(6\))/,
    ref: "SH-09: Dashboards sidebar nav and visibility badge contrast on main (6f832194)",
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
      /^(\.flex-1\.text-left|\.v2-nav-group-label > \.truncate|\.v2-nav-item--active > \.truncate|\.v2-table-row-hover:nth-child\(\d+\) > td:nth-child\(6\))/,
    ref: "SH-09: Reports sidebar nav and visibility badge contrast on main (6f832194)",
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
    // Verify modal focus leaves the closed dialog and returns to a live document control (not trapped)
    const afterEscape = await page.evaluate(() => ({
      inModal: Boolean(document.activeElement?.closest(".cds--modal.is-visible, [role='dialog']")),
      tag: document.activeElement?.tagName ?? "",
    }));
    expect(afterEscape.inModal).toBe(false);
    expect(afterEscape.tag).not.toBe("");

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
    await expect(page.locator(".v2-filter-panel--closed").first()).toBeAttached();
    await toggleFiltersBtn.press("Enter");
    await expect(toggleFiltersBtn).toHaveAttribute("aria-expanded", "true");
    await expect(page.locator(".v2-filter-panel--open").first()).toBeVisible();
    await expect(page.getByLabel("Window")).toBeVisible();
    await toggleFiltersBtn.press("Enter");
    await expect(toggleFiltersBtn).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator(".v2-filter-panel--closed").first()).toBeAttached();

    // Reports catalog search filter via keyboard
    await page.goto("/reports");
    const searchInput = page.getByPlaceholder(/Search reports/i);
    await searchInput.focus();
    await page.keyboard.type("Namespace");
    await expect(page.getByText("Namespace Cost Trend")).toBeVisible();
  });
});
