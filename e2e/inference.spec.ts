import { test, expect } from "./helpers/test-fixtures";

// Intent: IN-01..06 AI Inference Costs dashboard widgets, all aggregate/granularity/
// costBasis/trendMetric/tokensMode controls, HTTP 501 disabled, 504 timeout, and 500 recovery.
test.describe("AI Inference Costs widgets (IN-01..06)", () => {
  test("IN-01..05: populated inference widgets cover all aggregate, granularity, costBasis, trend metric, and tokens modes", async ({
    page,
    api,
  }) => {
    await api.install({
      overrides: {
        "/inferenceCost/timeseries": async (req, route) => {
          const agg = req.params.aggregate || "model_name";
          const basisScale = req.params.costBasis === "usage" ? 0.5 : 1;
          const keyA =
            agg === "model_version"
              ? "v2.1"
              : agg === "workload_type"
                ? "batch-infer"
                : "mistral-7b";
          await route.fulfill({
            status: 200,
            json: {
              code: 200,
              data: {
                inferenceCostSets: [
                  {
                    window: { start: "2026-12-10T00:00:00Z", end: "2026-12-11T00:00:00Z" },
                    inferenceCosts: {
                      [keyA]: {
                        totalCost: 240 * basisScale,
                        totalTokens: 20_000_000,
                        costPerMillionTokens: 12 * basisScale,
                        inputCostPerMillionTokens: 4 * basisScale,
                        outputCostPerMillionTokens: 18 * basisScale,
                      },
                    },
                  },
                ],
              },
            },
          });
        },
        "/inferenceCost/total": async (req, route) => {
          const basisScale = req.params.costBasis === "usage" ? 0.5 : 1;
          const winScale = req.params.window === "24h" ? 2 : 1;
          const agg = req.params.aggregate || "model_name";
          const primaryKey =
            agg === "model_version"
              ? "v2.1"
              : agg === "workload_type"
                ? "batch-infer"
                : "mistral-7b";
          await route.fulfill({
            status: 200,
            json: {
              code: 200,
              data: {
                window: { start: "2026-12-04T00:00:00Z", end: "2026-12-11T00:00:00Z" },
                inferenceCosts: {
                  [primaryKey]: {
                    totalCost: 240 * basisScale * winScale,
                    totalTokens: 20_000_000,
                    costPerMillionTokens: 12 * basisScale * winScale,
                    inputCostPerMillionTokens: 4 * basisScale * winScale,
                    outputCostPerMillionTokens: 18 * basisScale * winScale,
                  },
                  "llama-3-70b": {
                    totalCost: req.params.costBasis === "usage" ? 10 : 100,
                    totalTokens: 0,
                    costPerMillionTokens: 0,
                    inputCostPerMillionTokens: 0,
                    outputCostPerMillionTokens: 0,
                  },
                },
              },
            },
          });
        },
      },
    });

    await page.goto("/dashboard/5");
    await expect(page.getByRole("heading", { name: "AI Inference Costs" })).toBeVisible();

    await expect(page.getByText("mistral-7b").first()).toBeVisible();
    await expect(page.getByText("llama-3-70b").first()).toBeVisible();
    await expect(page.getByText("No tokens").first()).toBeVisible();

    // Expand filters on the trend widget
    await page.getByRole("button", { name: "Toggle filter options" }).first().click();

    // All 3 Aggregate-by options (note: returning to initial model_name may be served from service cache)
    const trendAgg = page.locator("#inference-trend-aggregate");
    for (const [agg, expectedLabel, expectFetch] of [
      ["model_version", "v2.1", true],
      ["workload_type", "batch-infer", true],
      ["model_name", "mistral-7b", false],
    ] as const) {
      api.clear();
      await trendAgg.selectOption(agg);
      if (expectFetch) {
        await expect
          .poll(() =>
            api.requests.some(
              (r) => r.path === "/inferenceCost/timeseries" && r.params.aggregate === agg,
            ),
          )
          .toBe(true);
      }
      await expect(page.getByText(expectedLabel).first()).toBeVisible();
    }

    // All 4 Granularities (returning to initial day may be served from service cache)
    const trendAccum = page.locator("#inference-trend-accumulate");
    for (const [accum, expectFetch] of [
      ["hour", true],
      ["week", true],
      ["month", true],
      ["day", false],
    ] as const) {
      api.clear();
      await trendAccum.selectOption(accum);
      if (expectFetch) {
        await expect
          .poll(() =>
            api.requests.some(
              (r) => r.path === "/inferenceCost/timeseries" && r.params.accumulate === accum,
            ),
          )
          .toBe(true);
      }
    }

    // Both Cost bases (returning to initial allocation may be served from service cache)
    const trendBasis = page.locator("#inference-trend-basis");
    for (const [basis, expectFetch] of [
      ["usage", true],
      ["allocation", false],
    ] as const) {
      api.clear();
      await trendBasis.selectOption(basis);
      if (expectFetch) {
        await expect
          .poll(() =>
            api.requests.some(
              (r) => r.path === "/inferenceCost/timeseries" && r.params.costBasis === basis,
            ),
          )
          .toBe(true);
      }
    }

    // All 3 Trend Metrics (totalCost, costPerMillionTokens, totalTokens)
    const trendMetric = page.locator("#inference-trend-metric");
    for (const metric of ["costPerMillionTokens", "totalTokens", "totalCost"] as const) {
      await trendMetric.selectOption(metric);
      await expect(trendMetric).toHaveValue(metric);
    }

    // Expand Cost per 1M Tokens filters and verify all 3 Tokens modes produce distinct rates
    const filterButtons = page.getByRole("button", { name: "Toggle filter options" });
    await filterButtons.nth(1).click();
    const tokensMetric = page.locator("select[id*='cost-per-million'][id*='metric'], select[id*='cpm'][id*='metric']").first();
    const rateWidget = page.getByTestId("inference-cost-per-million");
    await expect(rateWidget).toContainText("$12.000");

    if (await tokensMetric.count()) {
      await tokensMetric.selectOption("inputCostPerMillionTokens");
      await expect(rateWidget).toContainText("$4.000");
      await tokensMetric.selectOption("outputCostPerMillionTokens");
      await expect(rateWidget).toContainText("$18.000");
      await tokensMetric.selectOption("costPerMillionTokens");
      await expect(rateWidget).toContainText("$12.000");
    } else {
      // Fallback by label within the second widget
      const metricSelect = page.getByLabel("Tokens").first();
      await metricSelect.selectOption("inputCostPerMillionTokens");
      await expect(rateWidget).toContainText("$4.000");
      await metricSelect.selectOption("outputCostPerMillionTokens");
      await expect(rateWidget).toContainText("$18.000");
      await metricSelect.selectOption("costPerMillionTokens");
      await expect(rateWidget).toContainText("$12.000");
    }

    // Mandatory Cost per 1M Tokens sibling controls (Cost Basis & Window)
    const rateBasis = page.locator("select[id*='cost-per-million'][id*='basis'], select[id*='cpm'][id*='basis']").first();
    await expect(rateBasis).toBeVisible();
    await rateBasis.selectOption("usage");
    await expect(rateWidget).toContainText("$6.000");
    await rateBasis.selectOption("allocation");
    await expect(rateWidget).toContainText("$12.000");

    const rateWin = page.locator("select[id*='cost-per-million'][id*='window'], select[id*='cpm'][id*='window']").first();
    await expect(rateWin).toBeVisible();
    api.clear();
    await rateWin.selectOption("24h");
    await expect
      .poll(() =>
        api.requests.some((r) => r.path === "/inferenceCost/total" && r.params.window === "24h"),
      )
      .toBe(true);
    await expect(rateWidget).toContainText("$24.000");
    await rateWin.selectOption("7d");
    await expect(rateWidget).toContainText("$12.000");

    const rateAgg = page.locator("select[id*='cost-per-million'][id*='aggregate'], select[id*='cpm'][id*='aggregate']").first();
    await expect(rateAgg).toBeVisible();
    for (const [agg, expectedKey] of [
      ["model_version", "v2.1"],
      ["workload_type", "batch-infer"],
      ["model_name", "mistral-7b"],
    ] as const) {
      await rateAgg.selectOption(agg);
      await expect(rateWidget).toContainText(expectedKey);
    }

    // Exercise AI Inference Idle Cost widget sort, order, and window controls
    await filterButtons.nth(2).click();
    const idleSort = page.getByLabel("Sort by").first();
    const idleOrder = page.getByLabel("Order").first();
    const idleItems = page.getByTestId("inference-idle-ranking").locator("li");
    await expect(idleItems.first()).toContainText("mistral-7b");
    await idleOrder.selectOption("asc");
    await expect(idleItems.first()).toContainText("llama-3-70b");
    await idleSort.selectOption("idleFraction");
    await idleOrder.selectOption("desc");
    await expect(idleItems.first()).toContainText("llama-3-70b");
  });

  test("IN-06: HTTP 501 disabled, 504 timeout, and 500 error recovery display exact messages", async ({
    page,
    api,
  }) => {
    let mode: "501" | "504" | "500" | "ok" = "501";
    await api.install({
      overrides: {
        "/inferenceCost/timeseries": async (_req, route) => {
          if (mode === "501") {
            await route.fulfill({ status: 501, body: "Not Implemented" });
            return;
          }
          if (mode === "504") {
            await route.fulfill({ status: 504, body: "Gateway Timeout" });
            return;
          }
          if (mode === "500") {
            await route.fulfill({ status: 500, body: "Internal Server Error" });
            return;
          }
          await route.fulfill({
            status: 200,
            json: {
              code: 200,
              data: {
                inferenceCostSets: [
                  {
                    window: { start: "2026-12-10T00:00:00Z", end: "2026-12-11T00:00:00Z" },
                    inferenceCosts: {
                      "recovered-model": { totalCost: 42, totalTokens: 1_000_000 },
                    },
                  },
                ],
              },
            },
          });
        },
        "/inferenceCost/total": async (_req, route) => {
          if (mode === "501") {
            await route.fulfill({ status: 501, body: "Not Implemented" });
            return;
          }
          if (mode === "504") {
            await route.fulfill({ status: 504, body: "Gateway Timeout" });
            return;
          }
          if (mode === "500") {
            await route.fulfill({ status: 500, body: "Internal Server Error" });
            return;
          }
          await route.fulfill({
            status: 200,
            json: { code: 200, data: { inferenceCosts: {} } },
          });
        },
      },
    });

    await page.goto("/dashboard/5");
    await expect(
      page.getByText("Inference cost tracking is not enabled on this OpenCost instance.").first(),
    ).toBeVisible();

    // 504 timeout message on window change
    mode = "504";
    await page.getByRole("button", { name: "Toggle filter options" }).first().click();
    await page.locator("#inference-trend-window").selectOption("14d");
    await expect(
      page.getByText(/Timed out waiting for inference costs/i).first(),
    ).toBeVisible();

    // 500 error then recovery
    mode = "500";
    await page.locator("#inference-trend-window").selectOption("yesterday");
    await expect(page.getByText("Failed to load inference costs.").first()).toBeVisible();

    mode = "ok";
    await page.locator("#inference-trend-window").selectOption("7d");
    await expect(page.getByText("recovered-model").first()).toBeVisible();
  });
});
