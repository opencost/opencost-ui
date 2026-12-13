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

    // CL-16 (R01): Cloud Cost report empty, malformed payload, independent table-only 500,
    // independent graph-only 500, no-download export suppression, and recovery + restored export
    let mode: "empty" | "malformed" | "tableError" | "graphError" | "ok" = "empty";
    let unexpectedDownloads = 0;
    const downloadListener = () => {
      unexpectedDownloads += 1;
    };
    page.on("download", downloadListener);

    await api.install({
      overrides: {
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
          // In tableError / ok modes, graph succeeds (200)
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
      endpoint: "/cloudCost/view/table" | "/cloudCost/view/graph",
      expectedWindow: string,
      expectedStatus: number,
    ) =>
      page.waitForResponse((r) => {
        if (!r.url().includes(endpoint) || r.status() !== expectedStatus) return false;
        const win = new URL(r.url()).searchParams.get("window") ?? "";
        return win === expectedWindow;
      });

    // Empty state: today -> await BOTH table + graph for exact window, assert no download on Export
    const emptyTable = waitCloudEndpoint(
      "/cloudCost/view/table",
      "2026-03-09T00:00:00Z,2026-03-09T23:59:59Z",
      200,
    );
    const emptyGraph = waitCloudEndpoint(
      "/cloudCost/view/graph",
      "2026-03-09T00:00:00Z,2026-03-09T23:59:59Z",
      200,
    );
    await page.locator("#report-window-preset").selectOption("today");
    expect((await (await emptyTable).json()).data).toEqual([]);
    expect((await (await emptyGraph).json()).data).toEqual([]);
    await expect(page.getByText(/No data|Total:\s*\$0\.00/i).first()).toBeVisible();
    await page.getByRole("button", { name: "Export" }).click();
    await expect(page.getByText("Run report before exporting.")).toBeVisible();
    expect(unexpectedDownloads).toBe(0);

    // Malformed payload: last7 -> await BOTH table + graph for exact window, assert no download on Export
    mode = "malformed";
    const malTable = waitCloudEndpoint(
      "/cloudCost/view/table",
      "2026-03-03T00:00:00Z,2026-03-09T23:59:59Z",
      200,
    );
    const malGraph = waitCloudEndpoint(
      "/cloudCost/view/graph",
      "2026-03-03T00:00:00Z,2026-03-09T23:59:59Z",
      200,
    );
    await page.locator("#report-window-preset").selectOption("last7");
    expect((await (await malTable).json()).data).toBeNull();
    expect((await (await malGraph).json()).data).toBeNull();
    await expect(page.getByText(/No data|Total:\s*\$0\.00|error/i).first()).toBeVisible();
    await page.getByRole("button", { name: "Export" }).click();
    await expect(page.getByText("Run report before exporting.")).toBeVisible();
    expect(unexpectedDownloads).toBe(0);

    // Independent table-only HTTP 500 (graph returns 200): last14 -> await BOTH, assert no download
    mode = "tableError";
    const tableErrResp = waitCloudEndpoint(
      "/cloudCost/view/table",
      "2026-02-24T00:00:00Z,2026-03-09T23:59:59Z",
      500,
    );
    const tableErrGraphResp = waitCloudEndpoint(
      "/cloudCost/view/graph",
      "2026-02-24T00:00:00Z,2026-03-09T23:59:59Z",
      200,
    );
    await page.locator("#report-window-preset").selectOption("last14");
    await Promise.all([tableErrResp, tableErrGraphResp]);
    await expect(page.getByText(/500|failed|error/i).first()).toBeVisible();
    await page.getByRole("button", { name: "Export" }).click();
    await expect(page.getByText("Run report before exporting.")).toBeVisible();
    expect(unexpectedDownloads).toBe(0);

    // Independent graph-only HTTP 500 (table returns 200): last30 -> await BOTH, assert no download on Export
    mode = "graphError";
    const graphErrResp = waitCloudEndpoint(
      "/cloudCost/view/graph",
      "2026-02-08T00:00:00Z,2026-03-09T23:59:59Z",
      500,
    );
    const graphErrTableResp = waitCloudEndpoint(
      "/cloudCost/view/table",
      "2026-02-08T00:00:00Z,2026-03-09T23:59:59Z",
      200,
    );
    await page.locator("#report-window-preset").selectOption("last30");
    await Promise.all([graphErrResp, graphErrTableResp]);
    await expect(page.getByText(/500|failed|error/i).first()).toBeVisible();
    await page.getByRole("button", { name: "Export" }).click();
    await expect(page.getByText("Run report before exporting.")).toBeVisible();
    expect(unexpectedDownloads).toBe(0);

    // Recovery: yesterday -> await BOTH, remove adverse download guard, verify restored CSV export
    page.off("download", downloadListener);
    mode = "ok";
    const okTable = waitCloudEndpoint(
      "/cloudCost/view/table",
      "2026-03-08T00:00:00Z,2026-03-08T23:59:59Z",
      200,
    );
    const okGraph = waitCloudEndpoint(
      "/cloudCost/view/graph",
      "2026-03-08T00:00:00Z,2026-03-08T23:59:59Z",
      200,
    );
    await page.locator("#report-window-preset").selectOption("yesterday");
    expect((await (await okTable).json()).data).toEqual([
      { name: "AWS", cost: 150, kubernetesPercent: 0.5 },
    ]);
    await okGraph;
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
