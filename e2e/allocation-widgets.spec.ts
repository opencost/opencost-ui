import { test, expect } from "./helpers/test-fixtures";
import { inspectImageBytes, parseCsv } from "./helpers/csv";

// Intent: AW-01..12 & CH-01..04 Allocation dashboard widgets, $41/$32/$38/$29
// worked arithmetic, all window/granularity enums, mandatory Carbon chart table/CSV/PNG
// exports, legend toggles, 57-row pagination, drill-down, and synchronized AW-12 race.
test.describe("Allocation widgets and Carbon charts (AW-01..12, CH-01..04)", () => {
  test("AW-01, AW-05, AW-06, AW-08: Home summary and Allocations table reconcile $41/$32/$38/$29", async ({
    page,
    api,
  }) => {
    await page.goto("/dashboard/2");
    await expect(page.getByRole("heading", { name: "Allocations" })).toBeVisible();

    await expect(page.getByText("$41.00").first()).toBeVisible();
    const initialReq = api.requests.find((r) => r.path === "/allocation/compute");
    expect(initialReq?.params).toMatchObject({
      window: "7d",
      aggregate: "namespace",
      accumulate: "day",
      includeIdle: "true",
    });

    await page.getByRole("button", { name: "Toggle filter options" }).click();

    await page.getByLabel("Include unallocated costs").uncheck();
    await expect(page.getByText("$38.00").first()).toBeVisible();

    await page.getByLabel("Include idle costs").uncheck();
    await expect(page.getByText("$29.00").first()).toBeVisible();

    await page.getByLabel("Include unallocated costs").check();
    await expect(page.getByText("$32.00").first()).toBeVisible();
  });

  test("AW-03 (R04): every Window and Granularity enum sends exact decoded query params and updates visible result", async ({
    page,
    api,
  }) => {
    await api.install({
      overrides: {
        "/allocation/compute": async (req, route) => {
          const agg = req.params.aggregate || "namespace";
          const label = `ns-${req.params.window}-${req.params.accumulate}-${agg}`;
          await route.fulfill({
            status: 200,
            json: {
              code: 200,
              data: [
                {
                  [label]: {
                    name: label,
                    window: { start: "2026-12-10T00:00:00Z" },
                    minutes: 60,
                    cpuCost: 10,
                    ramCost: 5,
                    totalCost: 15,
                  },
                },
              ],
            },
          });
        },
      },
    });

    await page.goto("/dashboard/2");
    await expect(page.getByRole("cell", { name: "ns-7d-day-namespace" })).toBeVisible();
    await page.getByRole("button", { name: "Toggle filter options" }).click();

    for (const win of ["today", "yesterday", "24h", "48h", "week", "lastweek", "14d", "7d"]) {
      await page.getByLabel("Window").selectOption(win);
      await expect(page.getByRole("cell", { name: `ns-${win}-day-namespace` })).toBeVisible();
    }

    for (const gran of ["hour", "week", "weeknow", "month", "quarter", "all", "day"]) {
      await page.getByLabel("Granularity").selectOption(gran);
      await expect(page.getByRole("cell", { name: `ns-7d-${gran}-namespace` })).toBeVisible();
    }

    // AW-04: Exercise all 13 Aggregate by Carbon ComboBox groupings on Allocations dashboard
    const aggCombo = page.locator("#chart-alloc-aggregate");
    for (const [label, agg] of [
      ["Cluster", "cluster"],
      ["Node", "node"],
      ["Controller Kind", "controllerKind"],
      ["Controller", "controller"],
      ["DaemonSet", "daemonset"],
      ["Deployment", "deployment"],
      ["Job", "job"],
      ["Service", "service"],
      ["StatefulSet", "statefulset"],
      ["Pod", "pod"],
      ["Container", "container"],
      ["label:app.kubernetes.io/name", "label:app.kubernetes.io/name"],
      ["Namespace", "namespace"],
    ] as const) {
      await aggCombo.click();
      await page.getByRole("option", { name: label, exact: true }).click();
      await expect(page.getByRole("cell", { name: `ns-7d-day-${agg}` })).toBeVisible();
    }

    // AW-04: Custom label key trim/prefix ("  team  " -> "label:team") and explicit prefix ("annotation:owner")
    await aggCombo.click();
    await aggCombo.fill("  team  ");
    await aggCombo.press("Enter");
    await expect(page.getByRole("cell", { name: "ns-7d-day-label:team" })).toBeVisible();

    await aggCombo.click();
    await aggCombo.fill("annotation:owner");
    await aggCombo.press("Enter");
    await expect(page.getByRole("cell", { name: "ns-7d-day-annotation:owner" })).toBeVisible();

    // AW-04: Clearing the Aggregate by ComboBox must not send an empty aggregate param and preserves current selection
    api.clear();
    const clearAggBtn = page
      .locator(".cds--combo-box")
      .filter({ has: page.locator("#chart-alloc-aggregate") })
      .getByRole("button", { name: /Clear selected item/i });
    await expect(clearAggBtn).toBeVisible();
    await clearAggBtn.click();
    await aggCombo.press("Enter");
    expect(
      api.requests.some((r) => r.path === "/allocation/compute" && !r.params.aggregate),
    ).toBe(false);
    await expect(page.getByRole("cell", { name: "ns-7d-day-annotation:owner" })).toBeVisible();

    expect(api.unhandled).toEqual([]);
  });

  test("AW-07, CH-01, CH-02, CH-03, CH-04 (R05): mandatory Carbon chart mode, legend, Show as table, CSV, and PNG signature/dimensions", async ({
    page,
    api,
  }, testInfo) => {
    await page.goto("/dashboard/2");
    await expect(page.getByText("$41.00").first()).toBeVisible();

    // Bar -> Line -> Bar preserves data
    await page.getByRole("button", { name: "Line chart" }).click();
    await page.getByRole("button", { name: "Bar chart" }).click();

    // CH-04: Clicking a Carbon legend item solos that series (deactivating sibling series)
    // and clicking it again restores all series.
    const appsLegendItem = page.locator(".legend-item", { hasText: "apps" }).first();
    const batchLegendCheckbox = page
      .locator(".legend-item", { hasText: "batch" })
      .first()
      .locator('[role="checkbox"]')
      .first();
    await expect(batchLegendCheckbox).toHaveAttribute("aria-checked", "true");
    await appsLegendItem.click();
    await expect(batchLegendCheckbox).toHaveAttribute("aria-checked", "false");
    await appsLegendItem.click();
    await expect(batchLegendCheckbox).toHaveAttribute("aria-checked", "true");

    // CH-01 & CH-03: Mandatory Carbon toolbar Show as table + CSV + Export as PNG
    const showAsTableBtn = page
      .locator('.cds--cc--toolbar button[aria-label="Show as table"]')
      .first();
    await expect(showAsTableBtn).toBeVisible();
    await showAsTableBtn.click();
    const tableModal = page.getByRole("dialog", { name: "Tabular representation" });
    await expect(tableModal).toBeVisible();
    await expect(tableModal.getByRole("row", { name: /apps.*12\/10.*10/ })).toBeVisible();
    await expect(tableModal.getByRole("row", { name: /apps.*12\/11.*12/ })).toBeVisible();

    // Download CSV from inside Carbon table modal and validate full header + all 8 ordered rows
    const [csvDownload] = await Promise.all([
      page.waitForEvent("download"),
      tableModal.getByRole("button", { name: /Download as CSV/i }).click(),
    ]);
    const csvStream = await csvDownload.createReadStream();
    const csvBufs: Buffer[] = [];
    for await (const c of csvStream!) csvBufs.push(Buffer.from(c));
    const parsed = parseCsv(Buffer.concat(csvBufs).toString("utf-8"));
    expect(parsed[0]).toEqual(["Group", "x-value", "y-value"]);
    expect(parsed.slice(1)).toEqual([
      ["apps", "12/10", "10"],
      ["batch", "12/10", "3"],
      ["__unallocated__", "12/10", "2"],
      ["idle", "12/10", "4"],
      ["apps", "12/11", "12"],
      ["batch", "12/11", "4"],
      ["__unallocated__", "12/11", "1"],
      ["idle", "12/11", "5"],
    ]);
    await tableModal.getByRole("button", { name: /close modal/i }).click();

    // CH-02: Fullscreen toggle (Make fullscreen -> Exit fullscreen)
    const fullscreenBtn = page
      .locator('.cds--cc--toolbar button[aria-label="Make fullscreen"]')
      .first();
    await expect(fullscreenBtn).toBeVisible();
    await fullscreenBtn.click();
    const exitFullscreenBtn = page
      .locator('.cds--cc--toolbar button[aria-label="Exit fullscreen"]')
      .first();
    await expect(exitFullscreenBtn).toBeVisible();
    await exitFullscreenBtn.click();
    await expect(fullscreenBtn).toBeVisible();

    // CH-03: Export as PNG and Export as JPG and validate binary signatures + nonzero dimensions
    const chartToolbarMore = page
      .locator('.cds--cc--toolbar button[aria-label="More options"]')
      .first();
    await expect(chartToolbarMore).toBeVisible();
    await chartToolbarMore.click();
    const [pngDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: /Export as PNG|Export to PNG/i }).or(
        page.getByRole("menuitem", { name: /Export as PNG|Export to PNG/i }),
      ).first().click(),
    ]);
    const pngStream = await pngDownload.createReadStream();
    const pngBufs: Buffer[] = [];
    for await (const c of pngStream!) pngBufs.push(Buffer.from(c));
    const pngInfo = inspectImageBytes(Buffer.concat(pngBufs));
    expect(pngInfo.format).toBe("png");
    expect(pngInfo.width).toBeGreaterThan(0);
    expect(pngInfo.height).toBeGreaterThan(0);

    await chartToolbarMore.click();
    const [jpgDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: /Export as JPG|Export to JPG/i }).or(
        page.getByRole("menuitem", { name: /Export as JPG|Export to JPG/i }),
      ).first().click(),
    ]);
    const jpgStream = await jpgDownload.createReadStream();
    const jpgBufs: Buffer[] = [];
    for await (const c of jpgStream!) jpgBufs.push(Buffer.from(c));
    const jpgInfo = inspectImageBytes(Buffer.concat(jpgBufs));
    expect(jpgInfo.format).toBe("jpeg");
    expect(jpgInfo.width).toBeGreaterThan(0);
    expect(jpgInfo.height).toBeGreaterThan(0);

    // CH-04: Hover Day 1 Carbon stacked bar segment and verify exact worked-fixture breakdown
    // and total conservation (apps $10.00 + batch $3.00 + __unallocated__ $2.00 + idle $4.00 = $19.00)
    const firstBar = page.locator("svg path.bar").first();
    await expect(firstBar).toBeVisible();
    await firstBar.hover({ force: true });
    const tooltip = page.locator(".cds--cc--tooltip");
    await expect(tooltip).toBeVisible();
    const tooltipText = await tooltip.innerText();
    for (const expectedLine of [
      "apps: $10.00",
      "batch: $3.00",
      "__unallocated__: $2.00",
      "idle: $4.00",
      "Total: $19.00",
    ]) {
      expect(tooltipText, `Expected exact Day 1 tooltip line "${expectedLine}"`).toContain(
        expectedLine,
      );
    }
    // R05: Scoped light (white) and dark (g100) chart PNG captures verified via inspectImageBytes
    // and attached to the Playwright report artifacts
    const chartWrapper = page.locator(".cds--cc--chart-wrapper").first();
    const lightPng = await chartWrapper.screenshot({ type: "png" });
    const lightInfo = inspectImageBytes(lightPng);
    expect(lightInfo.format).toBe("png");
    expect(lightInfo.width).toBeGreaterThan(100);
    expect(lightInfo.height).toBeGreaterThan(100);
    await testInfo.attach("allocation-chart-light.png", {
      body: lightPng,
      contentType: "image/png",
    });

    await page.getByRole("button", { name: "Toggle theme" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-carbon-theme", "g100");
    await expect(firstBar).toBeVisible();
    const darkPng = await chartWrapper.screenshot({ type: "png" });
    const darkInfo = inspectImageBytes(darkPng);
    expect(darkInfo.format).toBe("png");
    expect(darkInfo.width).toBeGreaterThan(100);
    expect(darkInfo.height).toBeGreaterThan(100);
    expect(Buffer.compare(lightPng, darkPng)).not.toBe(0);
    await testInfo.attach("allocation-chart-dark.png", {
      body: darkPng,
      contentType: "image/png",
    });

    await page.getByRole("button", { name: "Toggle theme" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-carbon-theme", "white");

    // R05: Narrow container (480px) chart layout + bar hover tooltip check + long-label wrapping
    await page.setViewportSize({ width: 480, height: 800 });
    await expect(chartWrapper).toBeVisible();
    await expect
      .poll(async () => {
        const box = await chartWrapper.boundingBox();
        return box ? box.width : 9999;
      })
      .toBeLessThanOrEqual(480);
    const narrowBar = chartWrapper.locator("svg path.bar").first();
    await narrowBar.scrollIntoViewIfNeeded();
    const barBox = await narrowBar.boundingBox();
    expect(barBox && barBox.width > 0 && barBox.height > 0).toBe(true);
    await page.mouse.move(barBox!.x + barBox!.width / 2, barBox!.y + barBox!.height / 2);
    await expect(tooltip).toBeVisible();
    await expect(tooltip).toContainText("Total: $19.00");

    // R05 (CH-04): Long 60-char label on narrow 480px Carbon chart renders without clipping/NaN
    // and preserves full series label + exact formatted amount in tooltip
    const longLabel = "very-long-production-payments-settlement-namespace-0123456789";
    await api.install({
      overrides: {
        "/allocation/compute": async (_req, route) => {
          await route.fulfill({
            status: 200,
            json: {
              code: 200,
              data: [
                {
                  [longLabel]: {
                    name: longLabel,
                    window: { start: "2026-12-10T00:00:00Z", end: "2026-12-11T00:00:00Z" },
                    cpuCost: 12,
                    ramCost: 8,
                    totalCost: 20,
                  },
                },
              ],
            },
          });
        },
      },
    });
    await page.goto("/");
    await expect(chartWrapper).toBeVisible();
    await expect(page.getByText(longLabel).first()).toBeVisible();
    const longBar = chartWrapper.locator("svg path.bar").first();
    await longBar.scrollIntoViewIfNeeded();
    const longBarBox = await longBar.boundingBox();
    expect(longBarBox && longBarBox.width > 0 && longBarBox.height > 0).toBe(true);
    await page.mouse.move(
      longBarBox!.x + longBarBox!.width / 2,
      longBarBox!.y + longBarBox!.height / 2,
    );
    const longTooltip = page.locator('.cds--cc--tooltip[aria-hidden="false"]').first();
    await expect(longTooltip).toBeVisible();
    await expect(longTooltip).toContainText(longLabel);
    await expect(longTooltip).toContainText("$20.00");
    // Verify tooltip content is not clipped horizontally at 480px narrow viewport
    const tooltipClip = await longTooltip.evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    }));
    expect(tooltipClip.scrollWidth).toBeLessThanOrEqual(tooltipClip.clientWidth + 2);

    // R05 (CH-04): Sibling Recharts renderer on Allocation Report at narrow 768px viewport with long label
    await page.setViewportSize({ width: 768, height: 800 });
    await page.goto("/report/report-1");
    await page.getByRole("button", { name: /Collapse sidebar/i }).click();
    await expect(page.getByText("$20.00").first()).toBeVisible();
    await page.locator("#report-chart-type").selectOption("stackedBar");
    const rechartsSurface = page.locator(".recharts-wrapper > svg.recharts-surface").first();
    await expect(rechartsSurface).toBeVisible();
    await expect
      .poll(async () => {
        const b = await rechartsSurface.boundingBox();
        return b && b.width > 100 && b.width <= 768;
      })
      .toBe(true);
    await expect(page.locator(".recharts-legend-item", { hasText: longLabel })).toBeVisible();
    const rcBar = page.locator(".recharts-bar-rectangle").first();
    await expect(rcBar).toBeAttached();
    let settledRcBarBox: { x: number; y: number; width: number; height: number } | null = null;
    await expect
      .poll(async () => {
        const b = await rcBar.boundingBox();
        if (b && b.width > 0 && b.height > 5) {
          settledRcBarBox = b;
          return b.height;
        }
        return 0;
      })
      .toBeGreaterThan(5);
    expect(settledRcBarBox && settledRcBarBox.width > 0 && settledRcBarBox.height > 5).toBe(true);
    await page.mouse.move(
      settledRcBarBox!.x + settledRcBarBox!.width / 2,
      settledRcBarBox!.y + settledRcBarBox!.height / 2,
    );
    const rcLongTooltip = page.locator(".recharts-default-tooltip").first();
    await expect(rcLongTooltip).toContainText(new RegExp(`${longLabel}\\s*:\\s*20(?![\\d.])`));
    const rcTooltipClip = await rcLongTooltip.evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    }));
    expect(rcTooltipClip.scrollWidth).toBeLessThanOrEqual(rcTooltipClip.clientWidth + 2);

    // CH-04: Sibling Cloud Costs & Assets Carbon charts at narrow 480px viewport with 60-char label
    await api.install({
      overrides: {
        "/cloudCost/view/graph": async (_req, route) => {
          await route.fulfill({
            status: 200,
            json: {
              code: 200,
              data: [
                {
                  start: "2026-12-10T00:00:00Z",
                  end: "2026-12-11T00:00:00Z",
                  items: [{ name: longLabel, cost: 150 }],
                },
              ],
            },
          });
        },
        "/cloudCost/view/table": async (_req, route) => {
          await route.fulfill({
            status: 200,
            json: {
              code: 200,
              data: [{ name: longLabel, cost: 150, kubernetesPercent: 0.5 }],
            },
          });
        },
        "/assets": async (_req, route) => {
          await route.fulfill({
            status: 200,
            json: {
              code: 200,
              data: {
                [longLabel]: {
                  type: "Node",
                  properties: { name: longLabel, provider: "AWS", cluster: "prod", category: "Compute" },
                  labels: { displayName: longLabel },
                  totalCost: 20,
                  cpuCost: 12,
                  ramCost: 8,
                  end: "2026-12-11T00:00:00Z",
                },
              },
            },
          });
        },
      },
    });
    await page.setViewportSize({ width: 480, height: 800 });
    await page.goto("/dashboard/3");
    const cloudChart = page.locator(".cds--cc--chart-wrapper").first();
    await expect(cloudChart).toBeVisible();
    const cloudBar = cloudChart.locator("svg path.bar").first();
    await cloudBar.scrollIntoViewIfNeeded();
    const cloudBarBox = await cloudBar.boundingBox();
    expect(cloudBarBox && cloudBarBox.width > 0 && cloudBarBox.height > 0).toBe(true);
    await page.mouse.move(
      cloudBarBox!.x + cloudBarBox!.width / 2,
      cloudBarBox!.y + cloudBarBox!.height / 2,
    );
    const cloudTooltip = page.locator('.cds--cc--tooltip[aria-hidden="false"]').first();
    await expect(cloudTooltip).toBeVisible();
    await expect(cloudTooltip).toContainText(longLabel);
    await expect(cloudTooltip).toContainText("$150.00");
    const cloudClip = await cloudTooltip.evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    }));
    expect(cloudClip.scrollWidth).toBeLessThanOrEqual(cloudClip.clientWidth + 2);

    await page.goto("/dashboard/4");
    // AssetsVisualization renders Cost by Asset Type (PieChart) at index 0 and the per-asset
    // SwitchableChart bar chart (carrying the 60-char longLabel) at index 1.
    const assetsBarChart = page.locator(".cds--cc--chart-wrapper").nth(1);
    await expect(assetsBarChart).toBeVisible();
    const assetsBar = assetsBarChart.locator("svg path.bar").first();
    await assetsBar.scrollIntoViewIfNeeded();
    const assetsBarBox = await assetsBar.boundingBox();
    expect(assetsBarBox && assetsBarBox.width > 0 && assetsBarBox.height > 0).toBe(true);
    await page.mouse.move(
      assetsBarBox!.x + assetsBarBox!.width / 2,
      assetsBarBox!.y + assetsBarBox!.height / 2,
    );
    const assetsTooltip = page.locator('.cds--cc--tooltip[aria-hidden="false"]').first();
    await expect(assetsTooltip).toBeVisible();
    // AssetsVisualization truncates bar chart keys to 14 chars + "..." and formats raw numeric y-value
    await expect(assetsTooltip).toContainText("very-long-prod...");
    await expect(assetsTooltip).toContainText(/y-value\s*20(?![\d.])/);
    const assetsClip = await assetsTooltip.evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    }));
    expect(assetsClip.scrollWidth).toBeLessThanOrEqual(assetsClip.clientWidth + 2);
    // Verify the owning Assets bar chart itself preserves the full untruncated 60-char identifier
    // and exact amount (20) in its own Carbon Tabular representation dialog (not page-global cards).
    const assetsShowAsTableBtn = assetsBarChart
      .locator('.cds--cc--toolbar button[aria-label="Show as table"]')
      .first();
    await expect(assetsShowAsTableBtn).toBeVisible();
    await assetsShowAsTableBtn.click();
    const assetsTableModal = page.getByRole("dialog", { name: "Tabular representation" });
    await expect(assetsTableModal).toBeVisible();
    await expect(
      assetsTableModal.getByRole("row", { name: `${longLabel} ${longLabel} 20` }),
    ).toBeVisible();
    await assetsTableModal.getByRole("button", { name: /Close/i }).first().click();
    await page.setViewportSize({ width: 1280, height: 800 });
  });

  test("AW-09 & AW-10: 57-row pagination, sorting, and Namespace -> Controller Kind drill-down", async ({
    page,
    api,
  }) => {
    await api.install({
      overrides: {
        "/allocation/compute": async (req, route) => {
          if (req.params.aggregate === "controllerKind") {
            await route.fulfill({
              status: 200,
              json: {
                code: 200,
                data: [
                  {
                    deployment: {
                      name: "deployment",
                      window: { start: "2026-12-10T00:00:00Z" },
                      minutes: 60,
                      cpuCost: 8,
                      ramCost: 4,
                      totalCost: 12,
                    },
                  },
                ],
              },
            });
            return;
          }
          const rows: Record<string, unknown> = {};
          for (let i = 1; i <= 57; i++) {
            rows[`ns-${String(i).padStart(2, "0")}`] = {
              name: `ns-${String(i).padStart(2, "0")}`,
              window: { start: "2026-12-10T00:00:00Z" },
              minutes: 60,
              cpuCost: 58 - i,
              ramCost: 1,
              totalCost: 59 - i,
            };
          }
          await route.fulfill({ status: 200, json: { code: 200, data: [rows] } });
        },
      },
    });

    await page.goto("/dashboard/2");
    await expect(page.getByRole("cell", { name: "ns-01" })).toBeVisible();

    // R12: Exercise numeric column sorting in both directions on the paginated table
    const firstDataRow = () => page.locator("tbody tr").nth(1).locator("td").first();
    await expect(firstDataRow()).toHaveText("ns-01");
    await page.getByRole("button", { name: "CPU" }).click();
    await expect(firstDataRow()).toHaveText("ns-01");
    await page.getByRole("button", { name: "CPU" }).click();
    await expect(firstDataRow()).toHaveText("ns-57");
    await page.getByRole("button", { name: "Total cost" }).click();
    await expect(firstDataRow()).toHaveText("ns-01");

    await page.getByRole("button", { name: /^Next/i }).click();
    await expect(page.getByRole("cell", { name: "ns-26" })).toBeVisible();
    await page.getByRole("button", { name: /^Next/i }).click();
    await expect(page.getByRole("cell", { name: "ns-51" })).toBeVisible();

    await page.getByRole("cell", { name: "ns-51" }).getByText("ns-51").click();
    await expect(page.getByRole("cell", { name: "deployment" })).toBeVisible();
    expect(
      api.requests.some(
        (r) =>
          r.path === "/allocation/compute" &&
          r.params.aggregate === "controllerKind" &&
          r.params.filter === 'namespace:"ns-51"',
      ),
    ).toBe(true);
  });

  test("AW-11: empty response recovers cleanly when a valid filter is selected", async ({
    page,
    api,
  }) => {
    await api.install({
      overrides: {
        "/allocation/compute": async (req, route) => {
          if (req.params.window === "24h") {
            await route.fulfill({
              status: 200,
              json: {
                code: 200,
                data: [
                  {
                    fresh: {
                      name: "fresh-ns",
                      totalCost: 15,
                      window: { start: "2026-12-10T00:00:00Z" },
                    },
                  },
                ],
              },
            });
            return;
          }
          await route.fulfill({ status: 200, json: { code: 200, data: [] } });
        },
      },
    });

    await page.goto("/dashboard/2");
    await expect(page.getByText("No allocation data available.")).toBeVisible();

    await page.getByRole("button", { name: "Toggle filter options" }).click();
    await page.getByLabel("Window").selectOption("24h");
    await expect(page.getByRole("cell", { name: "fresh-ns" })).toBeVisible();
  });

  // R10: Complete navigation, setup, and fresh-result assertions BEFORE arming test.fail(),
  // then synchronize slow 14d response finish and assert post-stale application state.
  test(
    "AW-12 (known product regression): late cancelled response must not clear newer table results",
    async ({ page, api }) => {
      let markSlowStarted!: () => void;
      const slowStarted = new Promise<void>((r) => {
        markSlowStarted = r;
      });
      let releaseSlow!: () => void;
      const slowGate = new Promise<void>((r) => {
        releaseSlow = r;
      });

      await api.install({
        overrides: {
          "/allocation/compute": async (req, route) => {
            if (req.params.window === "14d") {
              markSlowStarted();
              await slowGate;
              await route.fulfill({
                status: 200,
                json: {
                  code: 200,
                  data: [
                    {
                      stale: {
                        name: "stale-ns",
                        totalCost: 999,
                        window: { start: "2026-12-10T00:00:00Z" },
                      },
                    },
                  ],
                },
              });
              return;
            }
            if (req.params.window === "24h") {
              await route.fulfill({
                status: 200,
                json: {
                  code: 200,
                  data: [
                    {
                      fresh: {
                        name: "fresh-ns",
                        totalCost: 15,
                        window: { start: "2026-12-10T00:00:00Z" },
                      },
                    },
                  ],
                },
              });
              return;
            }
            await route.fulfill({ status: 200, json: { code: 200, data: [] } });
          },
        },
      });

      // R10: Register a non-behavioral testability callback on globalThis invoked from
      // CostAllocationTable's load() finally block when the stale window=14d call settles.
      // Works identically whether the buggy consumer clears the table or a fixed consumer
      // ignores stale data without mutating the DOM.
      await page.addInitScript(() => {
        let resolveSettled: (() => void) | null = null;
        (globalThis as unknown as Record<string, unknown>).__aw12ConsumerSettled =
          new Promise<void>((r) => {
            resolveSettled = r;
          });
        (
          globalThis as unknown as {
            __opencostAllocationLoadSettled?: (w: string, wasCancelled: boolean) => void;
          }
        ).__opencostAllocationLoadSettled = (w: string) => {
          if (w === "14d") {
            requestAnimationFrame(() => resolveSettled?.());
          }
        };
      });

      await page.goto("/dashboard/2");
      await page.getByRole("button", { name: "Toggle filter options" }).click();

      const slowResponsePromise = page.waitForResponse(
        (res) => res.url().includes("/allocation/compute") && res.url().includes("window=14d"),
      );
      await page.getByLabel("Window").selectOption("14d");
      await slowStarted;

      await page.getByLabel("Window").selectOption("24h");
      await expect(page.getByRole("cell", { name: "fresh-ns" })).toBeVisible();

      releaseSlow();
      const slowResp = await slowResponsePromise;
      await slowResp.finished();
      await page.evaluate(
        () =>
          (globalThis as unknown as { __aw12ConsumerSettled: Promise<void> }).__aw12ConsumerSettled,
      );

      // Arm expected failure ONLY for the precise post-stale application-state assertion
      test.fail(
        true,
        "AW-12 regression on main (6f832194): late cancelled allocation response clears newer CostAllocationTable rows.",
      );
      await expect(page.getByRole("cell", { name: "fresh-ns" })).toBeVisible({ timeout: 250 });
    },
  );
});
