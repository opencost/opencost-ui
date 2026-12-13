import { test, expect } from "./helpers/test-fixtures";
import { parseCsv } from "./helpers/csv";

// Intent: CL-01..16 Cloud Cost combined widget, standalone table,
// all 4 metrics, all 6 breakdowns including Item modal, and Cloud Cost report with full CSV validation.
test.use({ fixedNow: "2026-03-09T12:00:00Z" });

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

    // All 6 Breakdowns + Date ranges with discriminating rendered rows (R04)
    await api.install({
      overrides: {
        "/cloudCost/view/table": async (req, route) => {
          const agg = req.params.aggregate || "provider";
          const win = req.params.window || "7d";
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
                { name: `cloud-${agg}-${win}`, cost: 120, kubernetesPercent: 0.4 },
              ],
            },
          });
        },
      },
    });
    for (const win of ["today", "yesterday", "24h", "48h", "week", "14d", "lastweek"]) {
      await page.getByLabel("Date range").first().selectOption(win);
      await expect(page.getByText(`cloud-provider-${win}`).first()).toBeVisible();
    }
    for (const agg of ["accountID", "invoiceEntityID", "service", "category", "provider"]) {
      await page.getByLabel("Breakdown").first().selectOption(agg);
      await expect(page.getByText(`cloud-${agg}-lastweek`).first()).toBeVisible();
    }

    // Item breakdown & item modal
    await page.getByLabel("Breakdown").first().selectOption("item");
    await expect(page.getByText("web-prod-1").first()).toBeVisible();
    await page.getByText("web-prod-1").first().click();
    await expect
      .poll(() => api.requests.some((r) => r.path === "/cloudCost"))
      .toBe(true);
    await page.keyboard.press("Escape");

    // Standalone Cloud Costs Table widget (second widget on /dashboard/3) controls & owning rows
    const standaloneCard = page
      .locator(".v2-widget-card")
      .filter({ hasText: "Cloud Costs Table" })
      .first();
    await standaloneCard.getByRole("button", { name: "Toggle filter options" }).click();
    for (const [agg, win, metric] of [
      ["provider", "24h", "ListCost"],
      ["accountID", "today", "InvoicedCost"],
      ["service", "14d", "AmortizedNetCost"],
    ] as const) {
      api.clear();
      await standaloneCard.getByLabel("Date range").selectOption(win);
      await standaloneCard.getByLabel("Breakdown").selectOption(agg);
      await standaloneCard.getByLabel("Cost metric").selectOption(metric);
      await expect(standaloneCard.getByText(`cloud-${agg}-${win}`).first()).toBeVisible();
      expect(
        api.requests.some(
          (r) =>
            r.path === "/cloudCost/view/table" &&
            r.params.aggregate === agg &&
            r.params.window === win &&
            r.params.costMetric === metric,
        ),
      ).toBe(true);
    }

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
  });

  test("CL-12..16 (R05): Cloud Cost report creation, autocomplete, and full parsed CSV export", async ({
    page,
    api,
  }) => {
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

    // CL-12..15: Exercise all 6 Cloud report Breakdowns and all 4 Cost Metrics with discriminating owning rows
    await api.install({
      overrides: {
        "/cloudCost/view/table": async (req, route) => {
          const agg = req.params.aggregate || "provider";
          const metric = req.params.costMetric || "AmortizedNetCost";
          const rowName = `report-${agg}-${metric}`;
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
    for (const agg of ["accountID", "invoiceEntityID", "service", "category", "provider"]) {
      await page.locator("#report-cloud-grouping").selectOption(agg);
      await expect(page.getByRole("cell", { name: `report-${agg}-AmortizedNetCost` })).toBeVisible();
    }
    // Item grouping queries /cloudCost directly (not /cloudCost/view/table) and renders item rows
    api.clear();
    await page.locator("#report-cloud-grouping").selectOption("item");
    await expect
      .poll(() => api.requests.some((r) => r.path === "/cloudCost"))
      .toBe(true);
    await expect(page.getByRole("cell", { name: /aws\/ec2\/i-web-1|web-prod-1/i }).first()).toBeVisible();
    await page.locator("#report-cloud-grouping").selectOption("provider");
    await expect(page.getByRole("cell", { name: "report-provider-AmortizedNetCost" })).toBeVisible();
    for (const metric of ["ListCost", "InvoicedCost", "AmortizedCost", "AmortizedNetCost"]) {
      await page.locator("#report-cloud-metric").selectOption(metric);
      await expect(page.getByRole("cell", { name: `report-provider-${metric}` })).toBeVisible();
    }

    // CL-16: Cloud Cost report empty, malformed payload, independent table/graph/totals/status 500
    // failures, query-correlated running-to-terminal settlement, no-download export suppression,
    // and recovery + restored export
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

    await api.install({
      overrides: {
        "/cloudCost/status": async (_req, route) => {
          if (mode === "statusError") {
            await route.fulfill({ status: 500, json: { code: 500, message: "Cloud status down" } });
            return;
          }
          await route.fulfill({ status: 200, json: { code: 200, data: [] } });
        },
        "/cloudCost/view/totals": async (_req, route) => {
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

    const assertSuppressedExport = async () => {
      await expect(page.getByRole("button", { name: "Run Report" })).toBeEnabled();
      await expect(page.getByText("$150.00")).toHaveCount(0);
      await expect(page.getByText("Run report before exporting.")).toBeHidden({ timeout: 4000 });
      const downloadPromise = page
        .waitForEvent("download", { timeout: 350 })
        .then(() => true)
        .catch(() => false);
      await page.getByRole("button", { name: "Export" }).click();
      await expect(page.getByText("Run report before exporting.")).toBeVisible();
      expect(await downloadPromise).toBe(false);
      expect(unexpectedDownloads).toBe(0);
    };

    const yesterdayWindow = "2026-03-08T00:00:00Z,2026-03-08T23:59:59Z";

    // Empty state: today -> await all 3 joined view endpoints for exact window
    const todayWin = "2026-03-09T00:00:00Z,2026-03-09T23:59:59Z";
    const emptyTable = waitCloudEndpoint("/cloudCost/view/table", todayWin, 200);
    const emptyGraph = waitCloudEndpoint("/cloudCost/view/graph", todayWin, 200);
    const emptyTotals = waitCloudEndpoint("/cloudCost/view/totals", todayWin, 200);
    await page.locator("#report-window-preset").selectOption("today");
    expect((await (await emptyTable).json()).data).toEqual([]);
    expect((await (await emptyGraph).json()).data).toEqual([]);
    await emptyTotals;
    await expect(page.getByText(/No data|Total:\s*\$0\.00/i).first()).toBeVisible();
    await assertSuppressedExport();

    // Malformed payload: last7 -> await all 3 joined view endpoints for exact window
    mode = "malformed";
    const last7Win = "2026-03-03T00:00:00Z,2026-03-09T23:59:59Z";
    const malTable = waitCloudEndpoint("/cloudCost/view/table", last7Win, 200);
    const malGraph = waitCloudEndpoint("/cloudCost/view/graph", last7Win, 200);
    const malTotals = waitCloudEndpoint("/cloudCost/view/totals", last7Win, 200);
    await page.locator("#report-window-preset").selectOption("last7");
    expect((await (await malTable).json()).data).toBeNull();
    expect((await (await malGraph).json()).data).toBeNull();
    expect((await (await malTotals).json()).data).toBeNull();
    await expect(page.getByText(/No data|Total:\s*\$0\.00|error/i).first()).toBeVisible();
    await assertSuppressedExport();

    // Independent table-only HTTP 500 (graph/totals 200): last14
    mode = "tableError";
    const last14Win = "2026-02-24T00:00:00Z,2026-03-09T23:59:59Z";
    const tableErrResp = waitCloudEndpoint("/cloudCost/view/table", last14Win, 500);
    const tableErrGraphResp = waitCloudEndpoint("/cloudCost/view/graph", last14Win, 200);
    const tableErrTotalsResp = waitCloudEndpoint("/cloudCost/view/totals", last14Win, 200);
    await page.locator("#report-window-preset").selectOption("last14");
    await Promise.all([tableErrResp, tableErrGraphResp, tableErrTotalsResp]);
    await expect(page.getByText(/500|failed|error/i).first()).toBeVisible();
    await assertSuppressedExport();

    // Independent graph-only HTTP 500 (table/totals 200): last30
    mode = "graphError";
    const last30Win = "2026-02-08T00:00:00Z,2026-03-09T23:59:59Z";
    const graphErrResp = waitCloudEndpoint("/cloudCost/view/graph", last30Win, 500);
    const graphErrTableResp = waitCloudEndpoint("/cloudCost/view/table", last30Win, 200);
    const graphErrTotalsResp = waitCloudEndpoint("/cloudCost/view/totals", last30Win, 200);
    await page.locator("#report-window-preset").selectOption("last30");
    await Promise.all([graphErrResp, graphErrTableResp, graphErrTotalsResp]);
    await expect(page.getByText(/500|failed|error/i).first()).toBeVisible();
    await assertSuppressedExport();

    // Independent totals-only HTTP 500 (table/graph/status 200): reload resets cache -> yesterday window
    mode = "totalsError";
    const totalsErrReportResp = waitCloudEndpoint("/cloudCost/view/totals", yesterdayWindow, 500);
    const totalsErrTableResp = waitCloudEndpoint("/cloudCost/view/table", yesterdayWindow, 200);
    const totalsErrGraphResp = waitCloudEndpoint("/cloudCost/view/graph", yesterdayWindow, 200);
    const totalsErrStatusResp = waitCloudEndpoint("/cloudCost/status", null, 200);
    await page.reload();
    await Promise.all([
      totalsErrReportResp,
      totalsErrTableResp,
      totalsErrGraphResp,
      totalsErrStatusResp,
    ]);
    await expect(page.getByText(/500|failed|error/i).first()).toBeVisible();
    await assertSuppressedExport();

    // Independent status-only HTTP 500 (table/graph/totals 200): reload resets in-memory status cache -> yesterday window
    mode = "statusError";
    const statusErrReportResp = waitCloudEndpoint("/cloudCost/status", null, 500);
    const statusErrTableResp = waitCloudEndpoint("/cloudCost/view/table", yesterdayWindow, 200);
    const statusErrGraphResp = waitCloudEndpoint("/cloudCost/view/graph", yesterdayWindow, 200);
    const statusErrTotalsResp = waitCloudEndpoint("/cloudCost/view/totals", yesterdayWindow, 200);
    await page.reload();
    await Promise.all([
      statusErrReportResp,
      statusErrTableResp,
      statusErrGraphResp,
      statusErrTotalsResp,
    ]);
    await expect(page.getByText(/500|failed|error/i).first()).toBeVisible();
    await assertSuppressedExport();

    // Recovery: reload with all 4 endpoints 200 for exact yesterday window, verify restored CSV export
    page.off("download", downloadListener);
    mode = "ok";
    const okTable = waitCloudEndpoint("/cloudCost/view/table", yesterdayWindow, 200);
    const okGraph = waitCloudEndpoint("/cloudCost/view/graph", yesterdayWindow, 200);
    const okTotals = waitCloudEndpoint("/cloudCost/view/totals", yesterdayWindow, 200);
    const okStatus = waitCloudEndpoint("/cloudCost/status", null, 200);
    await page.reload();
    expect((await (await okTable).json()).data).toEqual([
      { name: "AWS", cost: 150, kubernetesPercent: 0.5 },
    ]);
    await Promise.all([okGraph, okTotals, okStatus]);
    await expect(page.getByRole("button", { name: "Run Report" })).toBeEnabled();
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
