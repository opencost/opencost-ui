import { test, expect } from "./helpers/test-fixtures";
import { parseCsv } from "./helpers/csv";

// Intent: AL-01..10 Allocation reports: $24/$22/$23/$21 worked arithmetic,
// all 8 measures, all 7 granularities, ordered multi-groupings, autocomplete, error recovery, and CSV.
test.describe("Allocation reports (AL-01..10)", () => {
  // R04: Freeze browser clock so Last 14 / Last 30 preset UTC wire endpoints are exact
  test.use({ fixedNow: "2026-03-09T04:30:00Z" });
  test("AL-01, AL-03, AL-05, AL-10: $24/$22/$23/$21 CPU+RAM reconciliation and CSV export", async ({
    page,
    api,
  }) => {
    await page.goto("/report/report-1");
    await expect(page.getByText("Total Cost by Namespace")).toBeVisible();
    await expect(page.getByText("$30.00").first()).toBeVisible();

    const measure1 = page.locator("select").filter({ hasText: "Total Cost" }).first();
    await measure1.selectOption("cpuCost");
    await page.getByRole("button", { name: /\+ Add Measure/i }).click();
    const measure2 = page.locator("select").filter({ hasText: "Total Cost" }).nth(1);
    await measure2.selectOption("ramCost");

    await expect(page.getByText("CPU Cost, RAM Cost by Namespace")).toBeVisible();
    await expect(page.getByText("$24.00").first()).toBeVisible();

    await page.getByLabel("Include idle costs").uncheck();
    await expect(page.getByText("$22.00").first()).toBeVisible();

    await page.getByLabel("Include unallocated costs").uncheck();
    await expect(page.getByText("$21.00").first()).toBeVisible();

    await page.getByLabel("Include idle costs").check();
    await expect(page.getByText("$23.00").first()).toBeVisible();

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Export" }).click(),
    ]);
    const stream = await download.createReadStream();
    const chunks: Buffer[] = [];
    for await (const c of stream!) chunks.push(Buffer.from(c));
    const parsed = parseCsv(Buffer.concat(chunks).toString("utf-8"));
    expect(parsed[0]).toEqual(["Namespace", "CPU Cost, RAM Cost"]);
    expect(parsed.slice(1)).toEqual([
      ["team-a", "18"],
      ["team-b", "3"],
      ["__idle__", "2"],
    ]);

    expect(
      api.requests.some(
        (r) => r.path === "/allocation/compute" && r.params.metrics === "cpuCost,ramCost",
      ),
    ).toBe(true);
  });

  test("AL-02, AL-03, AL-04 (R04): every Measure, Granularity, and ordered multi-grouping sends exact decoded params", async ({
    page,
    api,
  }) => {
    await api.install({
      overrides: {
        "/allocation/compute": async (req, route) => {
          const metrics = req.params.metrics || "totalCost";
          const agg = req.params.aggregate || "namespace";
          const acc = req.params.accumulate || "day";
          const rowName = `${agg}-${acc}-${metrics}`;
          await route.fulfill({
            status: 200,
            json: {
              code: 200,
              data: [
                {
                  [rowName]: {
                    name: rowName,
                    window: { start: "2026-12-10T00:00:00Z" },
                    totalCost: 100,
                    cpuCost: 11,
                    gpuCost: 22,
                    ramCost: 33,
                    pvCost: 44,
                    networkCost: 55,
                    sharedCost: 66,
                    externalCost: 77,
                  },
                },
              ],
            },
          });
        },
      },
    });

    await page.goto("/report/report-1");
    await expect(page.getByRole("cell", { name: "namespace-day-totalCost" })).toBeVisible();

    const measureSelect = page.locator("select").filter({ hasText: "Total Cost" }).first();
    for (const [m, expected] of [
      ["cpuCost", "$11.00"],
      ["gpuCost", "$22.00"],
      ["ramCost", "$33.00"],
      ["pvCost", "$44.00"],
      ["networkCost", "$55.00"],
      ["sharedCost", "$66.00"],
      ["externalCost", "$77.00"],
      ["totalCost", "$100.00"],
    ]) {
      await measureSelect.selectOption(m);
      await expect(page.getByRole("cell", { name: `namespace-day-${m}` })).toBeVisible();
      await expect(page.getByText(expected).first()).toBeVisible();
    }

    const granSelect = page.locator("select").filter({ hasText: "Whole window" }).first();
    for (const gran of ["hour", "week", "weeknow", "month", "quarter", "all", "day"]) {
      await granSelect.selectOption(gran);
      await expect(page.getByRole("cell", { name: `namespace-${gran}-totalCost` })).toBeVisible();
    }

    // AL-04: Exercise all 13 predefined report primary groupings + custom label/annotation key + Save & reopen persistence
    const primaryGrouping = page.locator("#report-grouping-0");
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
      await primaryGrouping.click();
      await page.getByRole("option", { name: label, exact: true }).click();
      await expect(page.getByRole("cell", { name: `${agg}-day-totalCost` })).toBeVisible();
    }
    await primaryGrouping.click();
    await primaryGrouping.fill("  env  ");
    await primaryGrouping.press("Enter");
    await expect(page.getByRole("cell", { name: "label:env-day-totalCost" })).toBeVisible();
    await primaryGrouping.click();
    await primaryGrouping.fill("annotation:team");
    await primaryGrouping.press("Enter");
    await expect(page.getByRole("cell", { name: "annotation:team-day-totalCost" })).toBeVisible();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Report saved.")).toBeVisible();
    await page.reload();
    await expect(page.getByRole("cell", { name: "annotation:team-day-totalCost" })).toBeVisible();
    await page.locator("#report-grouping-0").click();
    await page.getByRole("option", { name: "Namespace", exact: true }).click();
    await expect(page.getByRole("cell", { name: "namespace-day-totalCost" })).toBeVisible();

    // AL-04 & AL-08: Add second grouping -> ordered aggregate=namespace,cluster + multi-series
    // chart rendering and total conservation across table, stackedBar, and pie modes
    await api.install({
      overrides: {
        "/allocation/compute": async (req, route) => {
          const agg = req.params.aggregate || "namespace";
          if (agg === "namespace,cluster") {
            await route.fulfill({
              status: 200,
              json: {
                code: 200,
                data: [
                  {
                    "apps/cluster-east": {
                      name: "apps/cluster-east",
                      window: { start: "2026-12-10T00:00:00Z" },
                      totalCost: 60,
                    },
                    "batch/cluster-west": {
                      name: "batch/cluster-west",
                      window: { start: "2026-12-10T00:00:00Z" },
                      totalCost: 40,
                    },
                  },
                ],
              },
            });
            return;
          }
          await route.fulfill({
            status: 200,
            json: {
              code: 200,
              data: [
                {
                  "single-series": {
                    name: "single-series",
                    window: { start: "2026-12-10T00:00:00Z" },
                    totalCost: 100,
                  },
                },
              ],
            },
          });
        },
      },
    });
    await page.getByRole("button", { name: /\+ Add Grouping/i }).click();
    await expect(page.getByRole("cell", { name: "apps/cluster-east" })).toBeVisible();
    await expect(page.getByRole("cell", { name: "batch/cluster-west" })).toBeVisible();
    await expect(page.getByText("$100.00").first()).toBeVisible();
    await page.locator("#report-chart-type").selectOption("stackedBar");
    await expect(page.locator(".recharts-legend-item", { hasText: "apps/cluster-east" })).toBeVisible();
    await expect(page.locator(".recharts-legend-item", { hasText: "batch/cluster-west" })).toBeVisible();
    await expect(page.getByText("$100.00").first()).toBeVisible();
    const barRects = page.locator(".recharts-bar-rectangle");
    await expect(barRects).toHaveCount(2);
    // Poll until Recharts bar animation finishes and heights preserve exact 60:40 (1.5x) ratio
    let settledBar0: { x: number; y: number; width: number; height: number } | null = null;
    await expect
      .poll(async () => {
        const b0 = await barRects.nth(0).boundingBox();
        const b1 = await barRects.nth(1).boundingBox();
        if (!b0 || !b1 || b0.height <= 5 || b1.height <= 5) return 999;
        settledBar0 = b0;
        return Math.abs(Math.max(b0.height, b1.height) / Math.min(b0.height, b1.height) - 1.5);
      })
      .toBeLessThan(0.15);
    await page.mouse.move(
      settledBar0!.x + settledBar0!.width / 2,
      settledBar0!.y + settledBar0!.height / 2,
    );
    const rcTooltip = page.locator(".recharts-default-tooltip").first();
    await expect(rcTooltip).toContainText("apps/cluster-east : 60");
    await expect(rcTooltip).toContainText("batch/cluster-west : 40");
    await page.locator("#report-chart-type").selectOption("pie");
    const pieSectors = page.locator(".recharts-pie-sector");
    await expect(pieSectors).toHaveCount(2);
    // Poll until Recharts pie sector animation settles, then hover and verify tooltip value
    let settledSectorBox: { x: number; y: number; width: number; height: number } | null = null;
    await expect
      .poll(async () => {
        const b = await pieSectors.first().boundingBox();
        if (b && b.width > 5 && b.height > 5) {
          settledSectorBox = b;
          return b.width;
        }
        return 0;
      })
      .toBeGreaterThan(5);
    await page.mouse.move(
      settledSectorBox!.x + settledSectorBox!.width / 2,
      settledSectorBox!.y + settledSectorBox!.height / 2,
    );
    await expect(page.locator(".recharts-default-tooltip").first()).toContainText(
      /(apps\/cluster-east\s*:\s*60|batch\/cluster-west\s*:\s*40)(?![\d.])/,
    );
    await expect(page.getByText("$100.00").first()).toBeVisible();
    await page.locator("#report-chart-type").selectOption("table");

    // R04: Last 14 days & Last 30 days presets emit EXACT fixed-clock UTC wire endpoints (inclusive of today 2026-03-09)
    for (const [preset, expectedWindow] of [
      ["last14", "2026-02-24T00:00:00Z,2026-03-09T23:59:59Z"],
      ["last30", "2026-02-08T00:00:00Z,2026-03-09T23:59:59Z"],
    ] as const) {
      api.clear();
      await page.locator("#report-window-preset").selectOption(preset);
      await expect
        .poll(() =>
          api.requests.some(
            (r) => r.path === "/allocation/compute" && r.params.window === expectedWindow,
          ),
        )
        .toBe(true);
    }
    await page.locator("#report-window-preset").selectOption("yesterday");

    // R04: All 6 chart types switch to their distinct owning visualizer and unmount prior renderers
    await page.locator("#report-chart-type").selectOption("table");
    await expect(page.locator("table").first()).toBeVisible();
    await expect(page.locator(".recharts-surface")).toHaveCount(0);
    for (const [chartType, presentSel, absentSel] of [
      ["stackedArea", ".recharts-area", ".recharts-pie"],
      ["line", ".recharts-line", ".recharts-area"],
      ["stackedBar", ".recharts-bar", ".recharts-line"],
      ["pie", ".recharts-pie", ".recharts-bar"],
      ["bar", ".recharts-bar", ".recharts-pie"],
    ] as const) {
      await page.locator("#report-chart-type").selectOption(chartType);
      await expect(page.locator(presentSel).first()).toBeAttached();
      await expect(page.locator(absentSel)).toHaveCount(0);
    }
    expect(api.unhandled).toEqual([]);
  });

  test("AL-06, AL-07, AL-09: filter autocomplete, error state, and recovery", async ({
    page,
    api,
  }) => {
    let failNext = true;
    await api.install({
      overrides: {
        "/allocation/compute": async (req, route) => {
          if (failNext && req.params.accumulate === "week") {
            failNext = false;
            await route.fulfill({ status: 500, json: { error: "Backend unavailable" } });
            return;
          }
          await route.fulfill({
            status: 200,
            json: {
              code: 200,
              data: [
                {
                  "cluster-east/apps": {
                    name: "cluster-east/apps",
                    window: { start: "2026-12-10T00:00:00Z" },
                    totalCost: 19,
                  },
                },
              ],
            },
          });
        },
      },
    });

    await page.goto("/report/report-1");
    await expect(page.getByRole("cell", { name: "cluster-east/apps" })).toBeVisible();

    await page.getByRole("button", { name: /\+ Add Filter Group/i }).click();
    const filterInput = page.getByPlaceholder("Value").first();
    await filterInput.focus();
    await expect(page.getByRole("button", { name: "apps" })).toBeVisible();
    await page.getByRole("button", { name: "apps" }).click();

    expect(
      api.requests.some(
        (r) =>
          r.path === "/allocation/autocomplete" &&
          r.params.field === "cluster" &&
          r.params.limit === "25",
      ),
    ).toBe(true);

    const granSelect = page.locator("select").filter({ hasText: "Whole window" }).first();
    await granSelect.selectOption("week");
    await expect(page.getByText(/Request failed with status code 500/i)).toBeVisible();

    await page.getByRole("button", { name: "Run Report" }).click();
    await expect(page.getByRole("cell", { name: "cluster-east/apps" })).toBeVisible();
  });
});
