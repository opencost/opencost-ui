import { test, expect } from "./helpers/test-fixtures";
import { parseCsv } from "./helpers/csv";

// Intent: CL-01..16 Cloud Cost combined widget, standalone table,
// all 4 metrics, all 6 breakdowns including Item modal, and Cloud Cost report with full CSV validation.
test.use({ fixedNow: "2026-03-09T12:00:00Z" });

function assertFullCloudViewContract(
  requests: Array<{ path: string; params: Record<string, string> }>,
  expected: {
    window: string;
    aggregate: string;
    costMetric: string;
    accumulate: string;
    filter: string;
  },
) {
  for (const ep of ["/cloudCost/view/table", "/cloudCost/view/graph", "/cloudCost/view/totals"]) {
    const match = requests.find(
      (r) =>
        r.path === ep &&
        r.params.window === expected.window &&
        r.params.aggregate === expected.aggregate &&
        r.params.costMetric === expected.costMetric &&
        r.params.accumulate === expected.accumulate,
    );
    expect(match, `Missing ${ep} matching ${JSON.stringify(expected)}`).toBeDefined();
    expect(match!.params.filter ?? "").toBe(expected.filter);
    expect(match!.params.limit).toBe("1000");
    expect(match!.params.metrics).toBeUndefined();
    expect(match!.params.includeIdle).toBeUndefined();
    expect(match!.params.includeUnallocated).toBeUndefined();
  }
  expect(requests.some((r) => r.path === "/cloudCost/status")).toBe(true);
}

test.describe("Cloud Cost widgets and reports (CL-01..16)", () => {
  test("CL-01..09 (R04): all 4 Cost Metrics and all 6 Breakdowns send decoded params and update visible totals", async ({
    page,
    api,
  }) => {
    await page.goto("/dashboard/3");
    await expect(page.getByRole("heading", { name: "Cloud Cost" })).toBeVisible();
    await expect(page.getByText("$150.00").first()).toBeVisible();
    await expect(page.getByText("43%").first()).toBeVisible();

    await page.getByRole("button", { name: "Toggle filter options" }).first().click();

    // All 4 Cost Metrics with distinct totals (1.0x=$150, 1.5x=$225, 1.2x=$180, 1.1x=$165)
    for (const [metric, total] of [
      ["ListCost", "$225.00"],
      ["InvoicedCost", "$180.00"],
      ["AmortizedCost", "$165.00"],
      ["AmortizedNetCost", "$150.00"],
    ]) {
      await page.getByLabel("Cost metric").first().selectOption(metric);
      await expect(page.getByText(total).first()).toBeVisible();
      expect(
        api.requests.some(
          (r) => r.path === "/cloudCost/view/totals" && r.params.costMetric === metric,
        ),
      ).toBe(true);
    }

    // All 6 Breakdowns + Date ranges (all 8 including return to 7d) with metric-scaled costs (R04)
    const metricCostMap: Record<string, number> = {
      ListCost: 150,
      InvoicedCost: 120,
      AmortizedCost: 110,
      AmortizedNetCost: 100,
    };
    await api.install({
      overrides: {
        "/cloudCost/view/table": async (req, route) => {
          const agg = req.params.aggregate || "provider";
          const win = req.params.window || "7d";
          const metric = req.params.costMetric || "AmortizedNetCost";
          const cost = metricCostMap[metric] ?? 100;
          if (agg === "item") {
            await route.fulfill({
              status: 200,
              json: {
                code: 200,
                data: [
                  {
                    name: "aws/ec2/i-web-1",
                    labelName: "web-prod-1",
                    providerID: "i-web-1",
                    cost: 90,
                    kubernetesPercent: 0.5,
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
                { name: `cloud-${agg}-${win}`, cost, kubernetesPercent: 0.4 },
              ],
            },
          });
        },
      },
    });
    const combinedCard = page
      .locator(".v2-widget-card")
      .filter({ hasText: /Cloud Cost/i })
      .filter({ hasNotText: "Cloud Costs Table" })
      .first();
    for (const win of ["today", "yesterday", "24h", "48h", "week", "14d", "lastweek"]) {
      await combinedCard.getByLabel("Date range").selectOption(win);
      await expect(combinedCard.getByText(`cloud-provider-${win}`).first()).toBeVisible();
    }
    // Return combined widget to 7d (served from cache with initial AWS row scoped to combinedCard)
    await combinedCard.getByLabel("Date range").selectOption("7d");
    await expect(combinedCard.getByRole("cell", { name: "AWS", exact: true }).first()).toBeVisible();
    await expect(combinedCard.getByText("$150.00").first()).toBeVisible();
    await expect(combinedCard.getByText("cloud-provider-lastweek")).toHaveCount(0);
    await combinedCard.getByLabel("Date range").selectOption("lastweek");
    for (const agg of ["accountID", "invoiceEntityID", "service", "category", "provider"]) {
      await combinedCard.getByLabel("Breakdown").selectOption(agg);
      await expect(combinedCard.getByText(`cloud-${agg}-lastweek`).first()).toBeVisible();
    }

    // Item breakdown & item modal (raw /cloudCost contract)
    api.clear();
    await combinedCard.getByLabel("Breakdown").selectOption("item");
    await expect(combinedCard.getByText("web-prod-1").first()).toBeVisible();
    await combinedCard.getByText("web-prod-1").first().click();
    await expect
      .poll(() =>
        api.requests.some(
          (r) =>
            r.path === "/cloudCost" &&
            r.params.window === "lastweek" &&
            r.params.costMetric === "AmortizedNetCost" &&
            r.params.aggregate === undefined &&
            r.params.accumulate === undefined &&
            r.params.limit === undefined,
        ),
      )
      .toBe(true);
    await page.keyboard.press("Escape");

    // Standalone Cloud Costs Table widget (second widget on /dashboard/3): all 8 Date ranges
    // (including 7d return), all 6 Breakdowns, and all 4 Cost Metrics with discriminating amounts
    // and full joined-endpoint decoded parameter verification.
    const standaloneCard = page
      .locator(".v2-widget-card")
      .filter({ hasText: "Cloud Costs Table" })
      .first();
    await standaloneCard.getByRole("button", { name: "Toggle filter options" }).click();
    for (const win of ["today", "yesterday", "24h", "48h", "week", "14d", "lastweek"]) {
      api.clear();
      await standaloneCard.getByLabel("Date range").selectOption(win);
      await expect(standaloneCard.getByText(`cloud-service-${win}`).first()).toBeVisible();
      if (win !== "lastweek") {
        assertFullCloudViewContract(api.requests, {
          window: win,
          aggregate: "service",
          costMetric: "AmortizedNetCost",
          accumulate: "day",
          filter: "",
        });
      }
    }
    // Return standalone widget to 7d (served from cache with initial AWS row)
    await standaloneCard.getByLabel("Date range").selectOption("7d");
    await expect(standaloneCard.getByRole("cell", { name: "AWS", exact: true }).first()).toBeVisible();
    await expect(standaloneCard.getByText("cloud-service-lastweek")).toHaveCount(0);
    await standaloneCard.getByLabel("Date range").selectOption("lastweek");
    for (const agg of ["provider", "accountID", "invoiceEntityID", "category", "service"]) {
      await standaloneCard.getByLabel("Breakdown").selectOption(agg);
      await expect(standaloneCard.getByText(`cloud-${agg}-lastweek`).first()).toBeVisible();
    }
    api.clear();
    await standaloneCard.getByLabel("Breakdown").selectOption("item");
    await expect(standaloneCard.getByText("web-prod-1").first()).toBeVisible();
    await standaloneCard.getByLabel("Breakdown").selectOption("service");
    await standaloneCard.getByLabel("Date range").selectOption("14d");
    for (const [metric, expectedAmount] of [
      ["ListCost", "$150.00"],
      ["InvoicedCost", "$120.00"],
      ["AmortizedCost", "$110.00"],
      ["AmortizedNetCost", "$100.00"],
    ] as const) {
      api.clear();
      await standaloneCard.getByLabel("Cost metric").selectOption(metric);
      const owningRow = standaloneCard
        .locator("tbody tr")
        .filter({ hasText: "cloud-service-14d" })
        .first();
      await expect(owningRow).toBeVisible();
      await expect(
        owningRow.getByRole("cell", { name: expectedAmount, exact: true }),
      ).toBeVisible();
      if (metric !== "AmortizedNetCost") {
        assertFullCloudViewContract(api.requests, {
          window: "14d",
          aggregate: "service",
          costMetric: metric,
          accumulate: "day",
          filter: "",
        });
      }
    }

    // CL-10: Delayed out-of-order widget query lifecycle — latest selection (24h) must win over
    // slow earlier selection (48h) on standalone Cloud Costs Table widget, with deterministic
    // owning-consumer settlement acknowledgement via __opencostCloudTableLoadSettled.
    let releaseSlow48h: (() => void) | null = null;
    const slow48hGate = new Promise<void>((resolve) => {
      releaseSlow48h = resolve;
    });
    let markSlow48hArrived: (() => void) | null = null;
    const slow48hArrived = new Promise<void>((resolve) => {
      markSlow48hArrived = resolve;
    });
    await api.install({
      overrides: {
        "/cloudCost/view/table": async (req, route) => {
          if (req.params.window === "48h" && req.params.costMetric === "ListCost") {
            markSlow48hArrived?.();
            await slow48hGate;
            await route.fulfill({
              status: 200,
              json: {
                code: 200,
                data: [{ name: "stale-48h-row", cost: 999, kubernetesPercent: 0.1 }],
              },
            });
            return;
          }
          await route.fulfill({
            status: 200,
            json: {
              code: 200,
              data: [{ name: `fresh-${req.params.window}-row`, cost: 125, kubernetesPercent: 0.5 }],
            },
          });
        },
      },
    });
    await page.evaluate(() => {
      (window as any).__cloudTableSettledEvents = [];
      (window as any).__opencostCloudTableLoadSettled = (win: string, cancelled: boolean) => {
        (window as any).__cloudTableSettledEvents.push({ win, cancelled });
      };
    });
    await standaloneCard.getByLabel("Cost metric").selectOption("ListCost");
    await standaloneCard.getByLabel("Date range").selectOption("48h");
    await slow48hArrived;
    await standaloneCard.getByLabel("Date range").selectOption("24h");
    await expect(standaloneCard.getByText("fresh-24h-row").first()).toBeVisible();
    await expect(standaloneCard.getByRole("cell", { name: "$125.00", exact: true })).toBeVisible();
    releaseSlow48h?.();
    // Deterministically await CloudCostTableWidget.load() settlement for the cancelled 48h request
    await expect
      .poll(() =>
        page.evaluate(() =>
          ((window as any).__cloudTableSettledEvents as Array<{ win: string; cancelled: boolean }>).some(
            (e) => e.win === "48h" && e.cancelled === true,
          ),
        ),
      )
      .toBe(true);
    await expect(standaloneCard.getByText("fresh-24h-row").first()).toBeVisible();
    await expect(standaloneCard.getByRole("cell", { name: "$125.00", exact: true })).toBeVisible();
    await expect(standaloneCard.getByText("stale-48h-row")).toHaveCount(0);

    // Independent /cloudCost/view/totals HTTP 500 (siblings 200) -> recovery -> independent /cloudCost/status HTTP 500
    let failTotals = true;
    let failStatus = false;
    await api.install({
      overrides: {
        "/cloudCost/view/totals": async (_req, route) => {
          if (failTotals) {
            await route.fulfill({ status: 500, json: { code: 500, message: "Totals down" } });
            return;
          }
          await route.fulfill({
            status: 200,
            json: { code: 200, data: { combined: { cost: 175, kubernetesPercent: 0.5 } } },
          });
        },
        "/cloudCost/status": async (_req, route) => {
          if (failStatus) {
            await route.fulfill({ status: 500, json: { code: 500, message: "Status down" } });
            return;
          }
          await route.fulfill({ status: 200, json: { code: 200, data: [] } });
        },
      },
    });
    // Phase 1: totals fails (500) while status/graph/table succeed (200) -> widget enters error state
    const totalsErrResp = page.waitForResponse(
      (r) => r.url().includes("/cloudCost/view/totals") && r.status() === 500,
    );
    const statusOkPhase1 = page.waitForResponse(
      (r) => r.url().includes("/cloudCost/status") && r.status() === 200,
    );
    await page.goto("/dashboard/3");
    await Promise.all([totalsErrResp, statusOkPhase1]);
    await expect(page.getByText("$175.00")).toHaveCount(0);
    await expect(page.getByText("No cloud cost data available.").first()).toBeVisible();

    // Phase 2: status fails independently (500) while totals/graph/table succeed (200) -> widget stays in error state
    failTotals = false;
    failStatus = true;
    const totalsOkPhase2 = page.waitForResponse(
      (r) => r.url().includes("/cloudCost/view/totals") && r.status() === 200,
    );
    const statusErrPhase2 = page.waitForResponse(
      (r) => r.url().includes("/cloudCost/status") && r.status() === 500,
    );
    await page.reload();
    await Promise.all([totalsOkPhase2, statusErrPhase2]);
    await expect(page.getByText("$175.00")).toHaveCount(0);
    await expect(page.getByText("No cloud cost data available.").first()).toBeVisible();

    // Phase 3: all four endpoints return 200 -> dashboard recovers and renders $175.00
    failStatus = false;
    const totalsOkPhase3 = page.waitForResponse(
      (r) => r.url().includes("/cloudCost/view/totals") && r.status() === 200,
    );
    const statusOkPhase3 = page.waitForResponse(
      (r) => r.url().includes("/cloudCost/status") && r.status() === 200,
    );
    await page.reload();
    await Promise.all([totalsOkPhase3, statusOkPhase3]);
    await expect(page.getByText("$175.00").first()).toBeVisible();

    // CL-11: Matching-window Cloud summary comparison on Home (/) while another source (/allocation/compute) fails,
    // plus independent Cloud totals failure fallback ($0.00 while Allocation $41.00 remains healthy) and recovery ($175.00).
    let failAlloc = true;
    await api.install({
      overrides: {
        "/allocation/compute": async (_req, route) => {
          if (failAlloc) {
            await route.fulfill({ status: 500, json: { code: 500, message: "Allocation down" } });
            return;
          }
          await route.fallback();
        },
        "/cloudCost/view/totals": async (_req, route) => {
          if (failTotals) {
            await route.fulfill({ status: 500, json: { code: 500, message: "Totals down" } });
            return;
          }
          await route.fulfill({
            status: 200,
            json: { code: 200, data: { combined: { cost: 175, kubernetesPercent: 0.5 } } },
          });
        },
      },
    });
    failTotals = false;
    const homeAllocErr = page.waitForResponse(
      (r) => r.url().includes("/allocation/compute") && r.status() === 500,
    );
    const homeCloudOkWithAllocFail = page.waitForResponse(
      (r) =>
        r.url().includes("/cloudCost/view/totals") &&
        r.url().includes("window=7d") &&
        r.status() === 200,
    );
    await page.goto("/");
    await Promise.all([homeAllocErr, homeCloudOkWithAllocFail]);
    const cloudSummaryCard = page.locator(".metric-card").filter({ hasText: "Cloud Cost" }).first();
    await expect(cloudSummaryCard).toBeVisible();
    await expect(cloudSummaryCard).toContainText("$175.00");
    await expect(
      page.locator(".metric-card").filter({ hasText: /Total Cost|Cluster/i }).first(),
    ).toContainText("$0.00");

    // Independent Cloud failure while Allocation is healthy (remove /allocation/compute override so default $41 fixture serves)
    failTotals = true;
    await api.install({
      overrides: {
        "/cloudCost/view/totals": async (_req, route) => {
          if (failTotals) {
            await route.fulfill({ status: 500, json: { code: 500, message: "Totals down" } });
            return;
          }
          await route.fulfill({
            status: 200,
            json: { code: 200, data: { combined: { cost: 175, kubernetesPercent: 0.5 } } },
          });
        },
      },
    });
    const homeTotalsErr = page.waitForResponse(
      (r) => r.url().includes("/cloudCost/view/totals") && r.status() === 500,
    );
    await page.reload();
    await homeTotalsErr;
    await expect(cloudSummaryCard).toContainText("$0.00");
    await expect(
      page.locator(".metric-card").filter({ hasText: /Total Cost|Cluster/i }).first(),
    ).toContainText("$41.00");

    failTotals = false;
    const homeTotalsOk = page.waitForResponse(
      (r) => r.url().includes("/cloudCost/view/totals") && r.status() === 200,
    );
    await page.reload();
    await homeTotalsOk;
    await expect(cloudSummaryCard).toContainText("$175.00");
  });

  test("CL-12..16 (R05): Cloud Cost report creation, autocomplete, and full parsed CSV export", async ({
    page,
    api,
  }) => {
    test.setTimeout(60_000);
    await page.goto("/reports");
    await page.getByRole("button", { name: /Create Report/i }).click();
    const modal = page.locator(".cds--modal.is-visible");
    await modal.getByLabel("Report Name").fill("Cloud Report");
    await modal.locator("select").first().selectOption("cloudCost");
    await modal.getByRole("button", { name: "Create Report" }).click();

    await expect(page.getByText("Cloud Cost by Provider")).toBeVisible();
    await expect(page.getByText("$150.00").first()).toBeVisible();

    await page.getByRole("button", { name: /\+ Add Filter Group/i }).click();
    const valInput = page.getByPlaceholder("Value").first();
    await valInput.focus();
    await expect(page.getByRole("button", { name: "AWS" })).toBeVisible();
    await page.getByRole("button", { name: "AWS" }).click();

    expect(api.requests.some((r) => r.path === "/cloudCost/autocomplete")).toBe(true);

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Export" }).click(),
    ]);
    expect(download.suggestedFilename()).toBe("cloud-report.csv");
    const stream = await download.createReadStream();
    const chunks: Buffer[] = [];
    for await (const c of stream!) chunks.push(Buffer.from(c));
    const parsed = parseCsv(Buffer.concat(chunks).toString("utf-8"));
    expect(parsed[0]).toEqual(["Provider", "AmortizedNetCost"]);
    expect(parsed.slice(1)).toEqual([
      ["AWS", "100"],
      ["GCP", "50"],
    ]);

    // CL-12..15: Exercise all 6 Cloud report Breakdowns, all 4 Cost Metrics, and all 7 Granularities
    // with required/absent decoded params and discriminating owning rows
    await api.install({
      overrides: {
        "/cloudCost/view/table": async (req, route) => {
          const agg = req.params.aggregate || "provider";
          const metric = req.params.costMetric || "AmortizedNetCost";
          const acc = req.params.accumulate || "day";
          const rowName = `report-${agg}-${metric}-${acc}`;
          await route.fulfill({
            status: 200,
            json: {
              code: 200,
              data: [{ name: rowName, cost: 135, kubernetesPercent: 0.5 }],
            },
          });
        },
        "/cloudCost/view/totals": async (_req, route) => {
          await route.fulfill({
            status: 200,
            json: { code: 200, data: { combined: { cost: 135, kubernetesPercent: 0.5 } } },
          });
        },
      },
    });
    const reportYesterdayWindow = "2026-03-08T00:00:00Z,2026-03-08T23:59:59Z";
    const expectedReportFilter = 'accountID:"AWS"';
    for (const agg of ["accountID", "invoiceEntityID", "service", "category", "provider"]) {
      await page.clock.fastForward(35_000);
      api.clear();
      await page.locator("#report-cloud-grouping").selectOption(agg);
      await expect(page.getByRole("cell", { name: `report-${agg}-AmortizedNetCost-day` })).toBeVisible();
      assertFullCloudViewContract(api.requests, {
        window: reportYesterdayWindow,
        aggregate: agg,
        costMetric: "AmortizedNetCost",
        accumulate: "day",
        filter: expectedReportFilter,
      });
    }
    // Item grouping queries /cloudCost directly (raw Item contract) and renders item rows
    api.clear();
    await page.locator("#report-cloud-grouping").selectOption("item");
    await expect
      .poll(() =>
        api.requests.some(
          (r) =>
            r.path === "/cloudCost" &&
            r.params.window === reportYesterdayWindow &&
            r.params.costMetric === "AmortizedNetCost" &&
            r.params.filter === expectedReportFilter &&
            r.params.aggregate === undefined &&
            r.params.accumulate === undefined &&
            r.params.limit === undefined,
        ),
      )
      .toBe(true);
    await expect(page.getByRole("cell", { name: /aws\/ec2\/i-web-1|web-prod-1/i }).first()).toBeVisible();
    await page.locator("#report-cloud-grouping").selectOption("provider");
    await expect(page.getByRole("cell", { name: "report-provider-AmortizedNetCost-day" })).toBeVisible();
    for (const metric of ["ListCost", "InvoicedCost", "AmortizedCost", "AmortizedNetCost"]) {
      api.clear();
      await page.locator("#report-cloud-metric").selectOption(metric);
      await expect(page.getByRole("cell", { name: `report-provider-${metric}-day` })).toBeVisible();
      if (metric !== "AmortizedNetCost") {
        assertFullCloudViewContract(api.requests, {
          window: reportYesterdayWindow,
          aggregate: "provider",
          costMetric: metric,
          accumulate: "day",
          filter: expectedReportFilter,
        });
      }
    }
    const cloudGranSelect = page.locator("select").filter({ hasText: "Whole window" }).first();
    for (const gran of ["hour", "week", "weeknow", "month", "quarter", "all", "day"]) {
      api.clear();
      await cloudGranSelect.selectOption(gran);
      await expect(
        page.getByRole("cell", { name: `report-provider-AmortizedNetCost-${gran}` }),
      ).toBeVisible();
      if (gran !== "day") {
        assertFullCloudViewContract(api.requests, {
          window: reportYesterdayWindow,
          aggregate: "provider",
          costMetric: "AmortizedNetCost",
          accumulate: gran,
          filter: expectedReportFilter,
        });
      }
    }

    // CL-16: Cloud Cost report empty, malformed payload, independent table/graph/totals/status 500
    // failures, synchronized running-to-terminal settlement across all 4 joined endpoints,
    // post-activation no-download export suppression, and recovery + restored export
    let mode:
      | "empty"
      | "malformed"
      | "tableError"
      | "graphError"
      | "totalsError"
      | "statusError"
      | "ok" = "empty";
    let unexpectedDownloads = 0;
    const downloadListener = () => {
      unexpectedDownloads += 1;
    };
    page.on("download", downloadListener);

    let runGatePromise: Promise<void> | null = null;
    let releaseRunGate: (() => void) | null = null;
    let onTableArrived: (() => void) | null = null;
    const armRunGate = () => {
      runGatePromise = new Promise<void>((resolve) => {
        releaseRunGate = resolve;
      });
      return new Promise<void>((resolve) => {
        onTableArrived = resolve;
      });
    };
    const awaitRunGate = async () => {
      const gate = runGatePromise;
      if (gate) await gate;
    };

    await api.install({
      overrides: {
        "/cloudCost/status": async (_req, route) => {
          await awaitRunGate();
          if (mode === "statusError") {
            await route.fulfill({ status: 500, json: { code: 500, message: "Cloud status down" } });
            return;
          }
          await route.fulfill({ status: 200, json: { code: 200, data: [] } });
        },
        "/cloudCost/view/totals": async (_req, route) => {
          await awaitRunGate();
          if (mode === "empty") {
            await route.fulfill({ status: 200, json: { code: 200, data: { combined: { cost: 0 } } } });
            return;
          }
          if (mode === "malformed") {
            await route.fulfill({ status: 200, json: { code: 200, data: null } });
            return;
          }
          if (mode === "totalsError") {
            await route.fulfill({ status: 500, json: { code: 500, message: "Cloud totals down" } });
            return;
          }
          await route.fulfill({
            status: 200,
            json: { code: 200, data: { combined: { cost: 150, kubernetesPercent: 0.5 } } },
          });
        },
        "/cloudCost/view/graph": async (_req, route) => {
          await awaitRunGate();
          if (mode === "empty") {
            await route.fulfill({ status: 200, json: { code: 200, data: [] } });
            return;
          }
          if (mode === "malformed") {
            await route.fulfill({ status: 200, json: { code: 200, data: null } });
            return;
          }
          if (mode === "graphError") {
            await route.fulfill({ status: 500, json: { code: 500, message: "Cloud graph down" } });
            return;
          }
          await route.fulfill({
            status: 200,
            json: {
              code: 200,
              data: [
                {
                  start: "2026-12-10T00:00:00Z",
                  end: "2026-12-11T00:00:00Z",
                  items: [{ name: "AWS", cost: 150 }],
                },
              ],
            },
          });
        },
        "/cloudCost/view/table": async (_req, route) => {
          if (onTableArrived) {
            const notify = onTableArrived;
            onTableArrived = null;
            notify();
          }
          await awaitRunGate();
          if (mode === "empty") {
            await route.fulfill({ status: 200, json: { code: 200, data: [] } });
            return;
          }
          if (mode === "malformed") {
            await route.fulfill({ status: 200, json: { code: 200, data: null } });
            return;
          }
          if (mode === "tableError") {
            await route.fulfill({ status: 500, json: { code: 500, message: "Cloud table down" } });
            return;
          }
          await route.fulfill({
            status: 200,
            json: {
              code: 200,
              data: [{ name: "AWS", cost: 150, kubernetesPercent: 0.5 }],
            },
          });
        },
      },
    });
    const waitCloudEndpoint = (
      endpoint:
        | "/cloudCost/view/table"
        | "/cloudCost/view/graph"
        | "/cloudCost/view/totals"
        | "/cloudCost/status",
      expectedWindow: string | null,
      expectedStatus: number,
    ) =>
      page.waitForResponse((r) => {
        if (!r.url().includes(endpoint) || r.status() !== expectedStatus) return false;
        if (!expectedWindow) return true;
        const win = new URL(r.url()).searchParams.get("window") ?? "";
        return win === expectedWindow;
      });

    const runSynchronizedPhase = async (
      expectedWindow: string,
      statuses: { table: number; graph: number; totals: number; status: number },
      trigger: () => Promise<void>,
    ) => {
      const arrived = armRunGate();
      const tableResp = waitCloudEndpoint("/cloudCost/view/table", expectedWindow, statuses.table);
      const graphResp = waitCloudEndpoint("/cloudCost/view/graph", expectedWindow, statuses.graph);
      const totalsResp = waitCloudEndpoint("/cloudCost/view/totals", expectedWindow, statuses.totals);
      const statusResp = waitCloudEndpoint("/cloudCost/status", null, statuses.status);
      await trigger();
      await arrived;
      // Observe owning running state before releasing all four gated responses
      await expect(page.getByRole("button", { name: "Running..." })).toBeDisabled();
      runGatePromise = null;
      releaseRunGate?.();
      const [t, g, tot, st] = await Promise.all([tableResp, graphResp, totalsResp, statusResp]);
      // Observe owning terminal transition back to enabled Run Report
      await expect(page.getByRole("button", { name: "Run Report" })).toBeEnabled();
      return { table: t, graph: g, totals: tot, status: st };
    };

    const assertSuppressedExport = async () => {
      await expect(page.getByText("$150.00")).toHaveCount(0);
      await expect(page.getByText("Run report before exporting.")).toBeHidden({ timeout: 4000 });
      await page.getByRole("button", { name: "Export" }).click();
      await expect(page.getByText("Run report before exporting.")).toBeVisible();
      // Complete bounded post-activation observation window after Export click finishes
      const lateDownload = await page
        .waitForEvent("download", { timeout: 350 })
        .then(() => true)
        .catch(() => false);
      expect(lateDownload).toBe(false);
      expect(unexpectedDownloads).toBe(0);
    };

    const yesterdayWindow = "2026-03-08T00:00:00Z,2026-03-08T23:59:59Z";

    // Empty state: today -> all 4 joined endpoints 200
    const emptyRes = await runSynchronizedPhase(
      "2026-03-09T00:00:00Z,2026-03-09T23:59:59Z",
      { table: 200, graph: 200, totals: 200, status: 200 },
      () => page.locator("#report-window-preset").selectOption("today").then(() => {}),
    );
    expect((await emptyRes.table.json()).data).toEqual([]);
    expect((await emptyRes.graph.json()).data).toEqual([]);
    await expect(page.getByText(/No data|Total:\s*\$0\.00/i).first()).toBeVisible();
    await assertSuppressedExport();

    // Malformed payload: last7 -> all 4 joined endpoints 200 with null data
    mode = "malformed";
    const malRes = await runSynchronizedPhase(
      "2026-03-03T00:00:00Z,2026-03-09T23:59:59Z",
      { table: 200, graph: 200, totals: 200, status: 200 },
      () => page.locator("#report-window-preset").selectOption("last7").then(() => {}),
    );
    expect((await malRes.table.json()).data).toBeNull();
    expect((await malRes.graph.json()).data).toBeNull();
    expect((await malRes.totals.json()).data).toBeNull();
    await expect(page.getByText(/No data|Total:\s*\$0\.00|error/i).first()).toBeVisible();
    await assertSuppressedExport();

    // Independent table-only HTTP 500 (graph/totals/status 200): last14
    mode = "tableError";
    await runSynchronizedPhase(
      "2026-02-24T00:00:00Z,2026-03-09T23:59:59Z",
      { table: 500, graph: 200, totals: 200, status: 200 },
      () => page.locator("#report-window-preset").selectOption("last14").then(() => {}),
    );
    await expect(page.getByText(/500|failed|error/i).first()).toBeVisible();
    await assertSuppressedExport();

    // Independent graph-only HTTP 500 (table/totals/status 200): last30
    mode = "graphError";
    await runSynchronizedPhase(
      "2026-02-08T00:00:00Z,2026-03-09T23:59:59Z",
      { table: 200, graph: 500, totals: 200, status: 200 },
      () => page.locator("#report-window-preset").selectOption("last30").then(() => {}),
    );
    await expect(page.getByText(/500|failed|error/i).first()).toBeVisible();
    await assertSuppressedExport();

    // Independent totals-only HTTP 500 (table/graph/status 200): reload -> yesterday window
    mode = "totalsError";
    await runSynchronizedPhase(
      yesterdayWindow,
      { table: 200, graph: 200, totals: 500, status: 200 },
      () => page.reload().then(() => {}),
    );
    await expect(page.getByText(/500|failed|error/i).first()).toBeVisible();
    await assertSuppressedExport();

    // Independent status-only HTTP 500 (table/graph/totals 200): reload -> yesterday window
    mode = "statusError";
    await runSynchronizedPhase(
      yesterdayWindow,
      { table: 200, graph: 200, totals: 200, status: 500 },
      () => page.reload().then(() => {}),
    );
    await expect(page.getByText(/500|failed|error/i).first()).toBeVisible();
    await assertSuppressedExport();

    // Recovery: reload with all 4 endpoints 200 for exact yesterday window, verify restored CSV export
    page.off("download", downloadListener);
    mode = "ok";
    const okRes = await runSynchronizedPhase(
      yesterdayWindow,
      { table: 200, graph: 200, totals: 200, status: 200 },
      () => page.reload().then(() => {}),
    );
    expect((await okRes.table.json()).data).toEqual([
      { name: "AWS", cost: 150, kubernetesPercent: 0.5 },
    ]);
    await expect(page.getByText("$150.00").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Export" })).toBeEnabled();
    const [recoveredDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Export" }).click(),
    ]);
    const recStream = await recoveredDownload.createReadStream();
    const recChunks: Buffer[] = [];
    for await (const c of recStream!) recChunks.push(Buffer.from(c));
    const recParsed = parseCsv(Buffer.concat(recChunks).toString("utf-8"));
    expect(recParsed.slice(1)).toEqual([["AWS", "150"]]);
  });
});
