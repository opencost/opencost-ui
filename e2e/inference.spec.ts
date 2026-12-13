import { test, expect } from "./helpers/test-fixtures";

// Intent: IN-01..06 AI Inference Costs dashboard widgets, all aggregate/granularity/
// costBasis/trendMetric/tokensMode controls, HTTP 501 disabled, 504 timeout, and 500 recovery.
test.describe("AI Inference Costs widgets (IN-01..06)", () => {
  test("IN-01..05: populated inference widgets cover all aggregate, granularity, costBasis, trend metric, and tokens modes", async ({
    page,
    api,
  }) => {
    const winMultiplier: Record<string, number> = {
      today: 1,
      yesterday: 2,
      "24h": 3,
      "48h": 4,
      week: 5,
      lastweek: 6,
      "14d": 7,
      "7d": 1,
    };
    const winKeyMap: Record<string, string> = {
      today: "m-today",
      yesterday: "m-yest",
      "24h": "m-24h",
      "48h": "m-48h",
      week: "m-week",
      lastweek: "m-lweek",
      "14d": "m-14d",
      "7d": "mistral-7b",
    };
    await api.install({
      overrides: {
        "/inferenceCost/timeseries": async (req, route) => {
          const agg = req.params.aggregate || "model_name";
          const win = req.params.window || "7d";
          const basisScale = req.params.costBasis === "usage" ? 0.5 : 1;
          const mult = winMultiplier[win] ?? 1;
          const keyA =
            agg === "model_version"
              ? "v2.1"
              : agg === "workload_type"
                ? "batch-infer"
                : winKeyMap[win] ?? "mistral-7b";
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
                        totalCost: 240 * basisScale * mult,
                        totalTokens: 20_000_000,
                        costPerMillionTokens: 12 * basisScale * mult,
                        inputCostPerMillionTokens: 4 * basisScale * mult,
                        outputCostPerMillionTokens: 18 * basisScale * mult,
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
          const win = req.params.window || "7d";
          const winScale = winMultiplier[win] ?? 1;
          const agg = req.params.aggregate || "model_name";
          const primaryKey =
            agg === "model_version"
              ? "v2.1"
              : agg === "workload_type"
                ? "batch-infer"
                : winKeyMap[win] ?? "mistral-7b";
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

    // Expand filters on all three widgets upfront so sibling select values can be asserted
    // while another widget holds a non-default selection.
    const trendCard = page
      .locator(".v2-widget-card")
      .filter({ has: page.locator("#inference-trend-window") })
      .first();
    const rateWidget = page.getByTestId("inference-cost-per-million");
    const idleRanking = page.getByTestId("inference-idle-ranking");
    const filterButtons = page.getByRole("button", { name: "Toggle filter options" });
    await filterButtons.nth(0).click();
    await filterButtons.nth(1).click();
    await filterButtons.nth(2).click();

    const trendWin = page.locator("#inference-trend-window");
    const trendAgg = page.locator("#inference-trend-aggregate");
    const rateWin = page
      .locator("select[id*='cost-per-million'][id*='window'], select[id*='cpm'][id*='window']")
      .first();
    const rateAgg = page
      .locator("select[id*='cost-per-million'][id*='aggregate'], select[id*='cpm'][id*='aggregate']")
      .first();
    const idleWin = page.locator("#inference-idle-window");
    const idleAgg = page.locator("#inference-idle-aggregate");

    // All 8 Trend Windows with discriminating series keys inside the owning trend card
    for (const [win, expectedKey, expectFetch] of [
      ["today", "m-today", true],
      ["yesterday", "m-yest", true],
      ["24h", "m-24h", true],
      ["48h", "m-48h", true],
      ["week", "m-week", true],
      ["lastweek", "m-lweek", true],
      ["14d", "m-14d", true],
      ["7d", "mistral-7b", false],
    ] as const) {
      api.clear();
      await trendWin.selectOption(win);
      if (expectFetch) {
        await expect
          .poll(() =>
            api.requests.some(
              (r) => r.path === "/inferenceCost/timeseries" && r.params.window === win,
            ),
          )
          .toBe(true);
      }
      await expect(trendCard.getByText(expectedKey).first()).toBeVisible();
      if (win === "24h") {
        // Active non-default Trend window (24h) must not alter sibling Rate or Idle widgets
        await expect(rateWin).toHaveValue("7d");
        await expect(idleWin).toHaveValue("7d");
        await expect(rateWidget).toContainText("mistral-7b");
        await expect(rateWidget).toContainText("$12.000");
        await expect(idleRanking).toContainText("mistral-7b");
        await expect(idleRanking).toContainText("$120.00 of $240.00");
      }
    }

    // All 3 Aggregate-by options (note: returning to initial model_name may be served from service cache)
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
      await expect(trendCard.getByText(expectedLabel).first()).toBeVisible();
      if (agg === "model_version") {
        // Active non-default Trend aggregate (model_version) must not alter sibling Rate or Idle widgets
        await expect(rateAgg).toHaveValue("model_name");
        await expect(idleAgg).toHaveValue("model_name");
        await expect(rateWidget).toContainText("mistral-7b");
        await expect(idleRanking).toContainText("mistral-7b");
      }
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

    // Verify all 3 Cost per 1M Tokens modes produce distinct rates
    const tokensMetric = page.locator("select[id*='cost-per-million'][id*='metric'], select[id*='cpm'][id*='metric']").first();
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

    await expect(rateWin).toBeVisible();
    for (const [win, expectedRate, expectFetch] of [
      ["today", "$12.000", true],
      ["yesterday", "$24.000", true],
      ["24h", "$36.000", true],
      ["48h", "$48.000", true],
      ["week", "$60.000", true],
      ["lastweek", "$72.000", true],
      ["14d", "$84.000", true],
      ["7d", "$12.000", false],
    ] as const) {
      api.clear();
      await rateWin.selectOption(win);
      if (expectFetch) {
        await expect
          .poll(() =>
            api.requests.some((r) => r.path === "/inferenceCost/total" && r.params.window === win),
          )
          .toBe(true);
      }
      await expect(rateWidget).toContainText(expectedRate);
      if (win === "24h") {
        // Active non-default Rate window (24h) must not alter Trend or Idle widgets
        await expect(trendWin).toHaveValue("7d");
        await expect(idleWin).toHaveValue("7d");
        await expect(trendCard.getByText("mistral-7b").first()).toBeVisible();
        await expect(idleRanking).toContainText("mistral-7b");
        await expect(idleRanking).toContainText("$120.00 of $240.00");
      }
    }

    await expect(rateAgg).toBeVisible();
    for (const [agg, expectedKey] of [
      ["model_version", "v2.1"],
      ["workload_type", "batch-infer"],
      ["model_name", "mistral-7b"],
    ] as const) {
      await rateAgg.selectOption(agg);
      await expect(rateWidget).toContainText(expectedKey);
      if (agg === "model_version") {
        // Active non-default Rate aggregate (model_version) must not alter Trend or Idle widgets
        await expect(trendAgg).toHaveValue("model_name");
        await expect(idleAgg).toHaveValue("model_name");
        await expect(trendCard.getByText("mistral-7b").first()).toBeVisible();
        await expect(idleRanking).toContainText("mistral-7b");
      }
    }

    // Exercise AI Inference Idle Cost widget all 8 windows, all 3 groupings, sort, and order controls
    const idleSort = page.getByLabel("Sort by").first();
    const idleOrder = page.getByLabel("Order").first();
    const idleItems = idleRanking.locator("li");
    await expect(idleItems.first()).toContainText("mistral-7b");
    for (const [win, expectedKey, mult] of [
      ["today", "m-today", 1],
      ["yesterday", "m-yest", 2],
      ["24h", "m-24h", 3],
      ["48h", "m-48h", 4],
      ["week", "m-week", 5],
      ["lastweek", "m-lweek", 6],
      ["14d", "m-14d", 7],
      ["7d", "mistral-7b", 1],
    ] as const) {
      api.clear();
      await idleWin.selectOption(win);
      const expectedIdle = (120 * mult).toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
      const expectedAlloc = (240 * mult).toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
      await expect(idleRanking).toContainText(expectedKey);
      await expect(idleRanking).toContainText(`$${expectedIdle} of $${expectedAlloc}`);
      if (win !== "7d") {
        // Usage basis was not previously fetched by rateWin for these windows, so Idle must fetch it
        expect(
          api.requests.some(
            (r) =>
              r.path === "/inferenceCost/total" &&
              r.params.window === win &&
              r.params.costBasis === "usage" &&
              r.params.aggregate === "model_name",
          ),
        ).toBe(true);
      }
      if (win === "14d") {
        // Active non-default Idle window (14d) must not alter Trend or Rate widgets
        await expect(trendWin).toHaveValue("7d");
        await expect(rateWin).toHaveValue("7d");
        await expect(trendCard.getByText("mistral-7b").first()).toBeVisible();
        await expect(rateWidget).toContainText("mistral-7b");
        await expect(rateWidget).toContainText("$12.000");
      }
    }
    for (const [agg, expectedKey] of [
      ["model_version", "v2.1"],
      ["workload_type", "batch-infer"],
      ["model_name", "mistral-7b"],
    ] as const) {
      api.clear();
      await idleAgg.selectOption(agg);
      await expect(idleRanking).toContainText(expectedKey);
      await expect(idleRanking).toContainText("$120.00 of $240.00");
      if (agg !== "model_name") {
        expect(
          api.requests.some(
            (r) =>
              r.path === "/inferenceCost/total" &&
              r.params.window === "7d" &&
              r.params.costBasis === "usage" &&
              r.params.aggregate === agg,
          ),
        ).toBe(true);
      }
      if (agg === "workload_type") {
        // Active non-default Idle aggregate (workload_type) must not alter Trend or Rate widgets
        await expect(trendAgg).toHaveValue("model_name");
        await expect(rateAgg).toHaveValue("model_name");
        await expect(trendCard.getByText("mistral-7b").first()).toBeVisible();
        await expect(rateWidget).toContainText("mistral-7b");
      }
    }
    await idleOrder.selectOption("asc");
    await expect(idleItems.first()).toContainText("llama-3-70b");
    await idleSort.selectOption("idleFraction");
    await idleOrder.selectOption("desc");
    await expect(idleItems.first()).toContainText("llama-3-70b");
    // Sibling-selection isolation: changing Idle widget controls must not alter Trend or Rate widgets
    await expect(trendCard.getByText("mistral-7b").first()).toBeVisible();
    await expect(rateWidget).toContainText("mistral-7b");
    await expect(rateWidget).toContainText("$12.000");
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
