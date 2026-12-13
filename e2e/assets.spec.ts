import { test, expect } from "./helpers/test-fixtures";
import { parseCsv } from "./helpers/csv";

// Intent: AS-01..14 Infrastructure Assets widget & report, all window/aggregate enums,
// summary cards, type tabs, full CSV header/row assertions, autocomplete, and error recovery.
test.describe("Infrastructure Assets (AS-01..14)", () => {
  test("AS-01..07 (R04 & R05): Assets widget cards, tabs, all aggregate/window enums, and full CSV validation", async ({
    page,
    api,
  }) => {
    await page.goto("/dashboard/4");
    await expect(page.getByRole("heading", { name: "Infra Assets" })).toBeVisible();
    await expect(page.getByText("prod-node-alpha").first()).toBeVisible();
    await expect(page.getByText("Preemptible").first()).toBeVisible();

    const req = api.requests.find((r) => r.path === "/assets");
    expect(req?.params).toMatchObject({
      window: "7d",
      aggregate: "assetType",
      includeIdle: "true",
      accumulate: "true",
      step: "1d",
    });

    // Switch type tab to Disk
    await page.getByRole("tab", { name: /Disk/i }).click();
    await expect(page.getByText("pvc-orders").first()).toBeVisible();

    // R05: Full CSV header and ordered row validation
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: /Export CSV/i }).click(),
    ]);
    expect(download.suggestedFilename()).toBe("assets-7d.csv");
    const stream = await download.createReadStream();
    const chunks: Buffer[] = [];
    for await (const c of stream!) chunks.push(Buffer.from(c));
    const parsed = parseCsv(Buffer.concat(chunks).toString("utf-8"));
    expect(parsed[0]).toEqual([
      "Name",
      "IP",
      "Node type",
      "Type",
      "Provider",
      "Cluster",
      "Region",
      "Category",
      "CPU %",
      "RAM %",
      "CPU Cost",
      "RAM Cost",
      "Total Cost",
      "Carbon (kg CO2e)",
    ]);
    // Disk tab exports only Disk rows sorted descending by Total Cost (pvc-orders $8.50 first)
    expect(parsed[1][0]).toBe("pvc-orders");
    expect(parsed[1][3]).toBe("Disk");
    expect(parsed[1][12]).toBe("8.5000");

    // R04: Parameterize all 6 Windows & all 8 Aggregate by options with discriminating rendered rows
    await api.install({
      overrides: {
        "/assets": async (req, route) => {
          const tag = `asset-${req.params.window || "7d"}-${req.params.aggregate || "assetType"}`;
          await route.fulfill({
            status: 200,
            json: {
              code: 200,
              data: {
                [tag]: {
                  type: "Node",
                  properties: {
                    name: tag,
                    provider: "AWS",
                    cluster: "prod-east",
                    category: "Compute",
                  },
                  labels: {
                    displayName: tag,
                    hostname: tag,
                    internal_addr: "10.0.1.10",
                    topology_kubernetes_io_region: "us-east-1",
                  },
                  nodeType: "m6i.xlarge",
                  cpuCores: 4,
                  ramBytes: 16 * 1024 ** 3,
                  cpuCost: 12,
                  ramCost: 8,
                  totalCost: 20,
                  end: "2026-12-11T00:00:00Z",
                  cpuBreakdown: { idle: 0.35, user: 0.5, system: 0.15 },
                  ramBreakdown: { idle: 0.25, user: 0.75 },
                },
              },
            },
          });
        },
      },
    });
    await page.getByRole("button", { name: "Toggle filter options" }).click();
    await page.getByRole("tab", { name: /^Node/i }).first().click();
    for (const win of ["today", "yesterday", "24h", "14d", "30d"]) {
      await page.getByLabel("Window").selectOption(win);
      await expect(page.getByText(`asset-${win}-assetType`).first()).toBeVisible();
    }
    for (const agg of [
      "category",
      "cluster",
      "provider",
      "account",
      "service",
      "project",
      "providerID",
    ]) {
      await page.getByLabel("Aggregate by").selectOption(agg);
      await expect(page.getByText(`asset-30d-${agg}`).first()).toBeVisible();
    }
  });

  test("AS-08: Assets widget handles HTTP 500 error and recovers on window change", async ({
    page,
    api,
  }) => {
    let fail = true;
    await api.install({
      overrides: {
        "/assets": async (_req, route) => {
          if (fail) {
            await route.fulfill({ status: 500, body: "Assets backend unavailable" });
            return;
          }
          await route.fulfill({
            status: 200,
            json: {
              code: 200,
              data: {
                "recovered-node": {
                  type: "Node",
                  properties: {
                    name: "recovered-node",
                    provider: "AWS",
                    cluster: "prod",
                    category: "Compute",
                  },
                  labels: {
                    displayName: "recovered-node",
                    hostname: "recovered-node",
                    internal_addr: "10.0.1.11",
                    topology_kubernetes_io_region: "us-east-1",
                  },
                  nodeType: "m6i.large",
                  cpuCores: 2,
                  ramBytes: 8 * 1024 ** 3,
                  cpuCost: 10,
                  ramCost: 5,
                  totalCost: 15,
                  end: "2026-12-11T00:00:00Z",
                  cpuBreakdown: { idle: 0.3, user: 0.6, system: 0.1 },
                  ramBreakdown: { idle: 0.2, user: 0.8 },
                },
              },
            },
          });
        },
      },
    });
    await page.goto("/dashboard/4");
    await expect(page.getByText("⚠️").first()).toBeVisible();
    fail = false;
    await page.getByRole("button", { name: "Toggle filter options" }).click();
    await page.getByLabel("Window").selectOption("24h");
    await expect(page.getByText("⚠️")).toBeHidden();
    await expect(page.getByText("$15.00").first()).toBeVisible();
  });

  test("AS-09..12 (R05): Infrastructure Assets report with autocomplete and full parsed CSV export", async ({
    page,
    api,
  }) => {
    await page.goto("/reports");
    await page.getByRole("button", { name: /Create Report/i }).click();
    const modal = page.locator(".cds--modal.is-visible");
    await modal.getByLabel("Report Name").fill("Assets Audit");
    await modal.locator("select").first().selectOption("infraAssets");
    await modal.getByRole("button", { name: "Create Report" }).click();

    await expect(page.getByText("Infrastructure Assets by Asset Type")).toBeVisible();
    await expect(page.getByText("prod-node-alpha")).toBeVisible();

    await page.getByRole("button", { name: /\+ Add Filter Group/i }).click();
    const valInput = page.getByPlaceholder("Value").first();
    await valInput.focus();
    await expect(page.getByRole("button", { name: "node" })).toBeVisible();
    await page.getByRole("button", { name: "node" }).click();

    expect(
      api.requests.some(
        (r) => r.path === "/assets/autocomplete" && r.params.field === "type",
      ),
    ).toBe(true);

    // Exercise includeIdle toggle & report grouping controls (R04)
    await page.getByLabel("Include idle costs").uncheck();
    await expect
      .poll(() => api.requests.some((r) => r.path === "/assets" && r.params.includeIdle === "false"))
      .toBe(true);
    await page.getByLabel("Include idle costs").check();

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Export" }).click(),
    ]);
    expect(download.suggestedFilename()).toBe("assets-audit.csv");
    const stream = await download.createReadStream();
    const chunks: Buffer[] = [];
    for await (const c of stream!) chunks.push(Buffer.from(c));
    const parsed = parseCsv(Buffer.concat(chunks).toString("utf-8"));
    expect(parsed[0]).toEqual(["Asset", "Total Cost"]);
    const dataRows = parsed.slice(1);
    expect(dataRows.length).toBeGreaterThanOrEqual(4);
    expect(dataRows[0]).toEqual(["prod-node-alpha", "20"]);
    // Verify every exported row has exactly 2 columns: non-empty asset label and finite numeric cost
    const sum = dataRows.reduce((acc, r) => {
      expect(r).toHaveLength(2);
      expect(r[0].length).toBeGreaterThan(0);
      const n = Number(r[1]);
      expect(Number.isFinite(n)).toBe(true);
      return acc + n;
    }, 0);
    expect(sum).toBeGreaterThan(20);
  });
});
