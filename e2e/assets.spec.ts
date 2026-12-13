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
    // R05: Disk tab exports ALL 9 Disk rows with all 14 columns in exact descending Total Cost order
    const expectedDiskRows = [
      ["pvc-orders", "", "", "Disk", "AWS", "cluster-east", "unknown", "Storage", "", "", "0.0000", "0.0000", "8.5000", "4.2500"],
      ["pvc-vol-8", "", "", "Disk", "AWS", "cluster-east", "unknown", "Storage", "", "", "0.0000", "0.0000", "5.0000", "2.5000"],
      ["pvc-vol-7", "", "", "Disk", "AWS", "cluster-east", "unknown", "Storage", "", "", "0.0000", "0.0000", "4.5000", "2.2500"],
      ["pvc-vol-6", "", "", "Disk", "AWS", "cluster-east", "unknown", "Storage", "", "", "0.0000", "0.0000", "4.0000", "2.0000"],
      ["pvc-vol-5", "", "", "Disk", "AWS", "cluster-east", "unknown", "Storage", "", "", "0.0000", "0.0000", "3.5000", "1.7500"],
      ["pvc-vol-4", "", "", "Disk", "AWS", "cluster-east", "unknown", "Storage", "", "", "0.0000", "0.0000", "3.0000", "1.5000"],
      ["pvc-vol-3", "", "", "Disk", "AWS", "cluster-east", "unknown", "Storage", "", "", "0.0000", "0.0000", "2.5000", "1.2500"],
      ["pvc-vol-2", "", "", "Disk", "AWS", "cluster-east", "unknown", "Storage", "", "", "0.0000", "0.0000", "2.0000", "1.0000"],
      ["pvc-vol-1", "", "", "Disk", "AWS", "cluster-east", "unknown", "Storage", "", "", "0.0000", "0.0000", "1.5000", "0.7500"],
    ];
    expect(parsed.slice(1)).toEqual(expectedDiskRows);

    // R05: Switch to All tab and verify Export CSV includes all 13 assets with ALL 14 columns
    await page.getByRole("tab", { name: /^All/i }).click();
    const [allDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: /Export CSV/i }).click(),
    ]);
    const allStream = await allDownload.createReadStream();
    const allChunks: Buffer[] = [];
    for await (const c of allStream!) allChunks.push(Buffer.from(c));
    const allParsed = parseCsv(Buffer.concat(allChunks).toString("utf-8"));
    expect(allParsed[0]).toEqual(parsed[0]);
    expect(allParsed.slice(1)).toHaveLength(13);
    expect(allParsed.slice(1)).toEqual([
      ["prod-node-alpha", "10.0.1.10", "m6i.xlarge", "Node", "AWS", "cluster-east", "us-east-1", "Compute", "65", "75", "14.0000", "6.0000", "20.0000", "10.0000"],
      ["worker-beta", "", "n2-standard-4", "Node", "GCP", "cluster-west", "us-west-2", "Compute", "", "50", "8.0000", "4.0000", "12.0000", "6.0000"],
      ["pvc-orders", "", "", "Disk", "AWS", "cluster-east", "unknown", "Storage", "", "", "0.0000", "0.0000", "8.5000", "4.2500"],
      ["ingress-main", "", "", "LoadBalancer", "AWS", "cluster-east", "unknown", "Network", "", "", "0.0000", "0.0000", "5.5000", "2.7500"],
      ["pvc-vol-8", "", "", "Disk", "AWS", "cluster-east", "unknown", "Storage", "", "", "0.0000", "0.0000", "5.0000", "2.5000"],
      ["pvc-vol-7", "", "", "Disk", "AWS", "cluster-east", "unknown", "Storage", "", "", "0.0000", "0.0000", "4.5000", "2.2500"],
      ["pvc-vol-6", "", "", "Disk", "AWS", "cluster-east", "unknown", "Storage", "", "", "0.0000", "0.0000", "4.0000", "2.0000"],
      ["pvc-vol-5", "", "", "Disk", "AWS", "cluster-east", "unknown", "Storage", "", "", "0.0000", "0.0000", "3.5000", "1.7500"],
      ["pvc-vol-4", "", "", "Disk", "AWS", "cluster-east", "unknown", "Storage", "", "", "0.0000", "0.0000", "3.0000", "1.5000"],
      ["pvc-vol-3", "", "", "Disk", "AWS", "cluster-east", "unknown", "Storage", "", "", "0.0000", "0.0000", "2.5000", "1.2500"],
      ["pvc-vol-2", "", "", "Disk", "AWS", "cluster-east", "unknown", "Storage", "", "", "0.0000", "0.0000", "2.0000", "1.0000"],
      ["pvc-vol-1", "", "", "Disk", "AWS", "cluster-east", "unknown", "Storage", "", "", "0.0000", "0.0000", "1.5000", "0.7500"],
      ["control-plane", "", "", "ClusterManagement", "GCP", "cluster-west", "unknown", "Management", "", "", "0.0000", "0.0000", "0.0000", "0.0000"],
    ]);

    // R04: Parameterize all 6 Windows & all 8 Aggregate by options with discriminating rendered rows
    await api.install({
      overrides: {
        "/assets": async (req, route) => {
          const tag = `asset-${req.params.window || "7d"}-${req.params.aggregate || "assetType"}`;
          await route.fulfill({
            status: 200,
            json: {
              code: 200,
              data:
                req.params.accumulate === "false"
                  ? {
                      [`daily-${tag}`]: {
                        type: "Node",
                        properties: {
                          name: `daily-${tag}`,
                          provider: "AWS",
                          cluster: "prod-east",
                          category: "Compute",
                        },
                        labels: { displayName: `daily-${tag}` },
                        nodeType: "m6i.xlarge",
                        cpuCores: 4,
                        ramBytes: 16 * 1024 ** 3,
                        cpuCost: 20,
                        ramCost: 13,
                        totalCost: 33,
                        end: "2026-12-10T00:00:00Z",
                        cpuBreakdown: { idle: 0.35, user: 0.5, system: 0.15 },
                        ramBreakdown: { idle: 0.25, user: 0.75 },
                      },
                    }
                  : {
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

    // R04: Exercise Assets Time (accumulate) control and verify decoded param + distinct Daily result
    expect(
      api.requests.some((r) => r.path === "/assets" && r.params.accumulate === "true"),
    ).toBe(true);
    api.clear();
    await page.getByLabel("Time").selectOption("false");
    await expect
      .poll(() =>
        api.requests.some((r) => r.path === "/assets" && r.params.accumulate === "false"),
      )
      .toBe(true);
    await expect(page.getByText("$33.00").first()).toBeVisible();
    await expect(page.getByText("daily-asset-30d-providerID").first()).toBeVisible();
    await page.getByLabel("Time").selectOption("true");
    await expect(page.getByLabel("Time")).toHaveValue("true");
    await expect(page.getByText("$20.00").first()).toBeVisible();
  });

  test("AS-08: Assets widget handles HTTP 500 error, empty state, stale-response race, and recovers", async ({
    page,
    api,
  }) => {
    let mode: "error" | "empty" | "race" | "ok" = "error";
    let releaseSlow!: () => void;
    const slowGate = new Promise<void>((r) => {
      releaseSlow = r;
    });
    let resolveSlowStarted!: () => void;
    const slowStarted = new Promise<void>((r) => {
      resolveSlowStarted = r;
    });

    await api.install({
      overrides: {
        "/assets": async (req, route) => {
          if (mode === "error") {
            await route.fulfill({ status: 500, body: "Assets backend unavailable" });
            return;
          }
          if (mode === "empty") {
            await route.fulfill({ status: 200, json: { code: 200, data: {} } });
            return;
          }
          if (mode === "race" && req.params.window === "14d") {
            resolveSlowStarted();
            await slowGate;
            await route.fulfill({
              status: 200,
              json: {
                code: 200,
                data: {
                  "stale-node": {
                    type: "Node",
                    properties: { name: "stale-node", provider: "AWS", cluster: "prod", category: "Compute" },
                    labels: { displayName: "stale-node" },
                    totalCost: 999,
                    cpuCost: 999,
                    ramCost: 0,
                    end: "2026-12-11T00:00:00Z",
                  },
                },
              },
            });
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
    await expect(page.getByText(/Could not load assets/i).first()).toBeVisible();

    mode = "empty";
    await page.getByRole("button", { name: "Toggle filter options" }).click();
    await page.getByLabel("Window").selectOption("yesterday");
    await expect(page.getByText(/No assets returned for this window/i).first()).toBeVisible();

    // Loading state while slow 14d response is in-flight (Assets unmounts filters while loading)
    mode = "race";
    const slowRespPromise = page.waitForResponse(
      (r) => r.url().includes("/assets") && r.url().includes("window=14d"),
    );
    await page.getByLabel("Window").selectOption("14d");
    await slowStarted;
    await expect(page.getByLabel("Window")).toHaveCount(0);
    releaseSlow();
    await (await slowRespPromise).finished();
    await expect(page.getByText("$999.00").first()).toBeVisible();

    // Recovery to 24h clears previous state and renders exact $15.00
    mode = "ok";
    await page.getByRole("button", { name: "Toggle filter options" }).click();
    await page.getByLabel("Window").selectOption("24h");
    await expect(page.getByText("⚠️")).toBeHidden();
    await expect(page.getByText("$15.00").first()).toBeVisible();
    await expect(page.getByText("$999.00")).toHaveCount(0);
  });

  test("AS-09..12 (R05): Infrastructure Assets report with autocomplete and full parsed CSV export", async ({
    page,
    api,
  }) => {
    await page.clock.install();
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

    // Exercise includeIdle toggle & Assets report grouping controls (R04)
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
    // R05: Assert exact complete 13-row ordered CSV matching buildAssetsFixture()
    expect(parsed.slice(1)).toEqual([
      ["prod-node-alpha", "20"],
      ["worker-beta", "12"],
      ["pvc-orders", "8.5"],
      ["ingress-main", "5.5"],
      ["control-plane", "0"],
      ["pvc-vol-1", "1.5"],
      ["pvc-vol-2", "2"],
      ["pvc-vol-3", "2.5"],
      ["pvc-vol-4", "3"],
      ["pvc-vol-5", "3.5"],
      ["pvc-vol-6", "4"],
      ["pvc-vol-7", "4.5"],
      ["pvc-vol-8", "5"],
    ]);

    // R04: Exercise Assets report grouping controls with distinct owning results per grouping
    const groupSelect = page.locator("select").filter({ hasText: "Asset Type" }).first();
    await api.install({
      overrides: {
        "/assets": async (req, route) => {
          const agg = req.params.aggregate || "assetType";
          const name = `report-asset-${agg}`;
          await route.fulfill({
            status: 200,
            json: {
              code: 200,
              data: {
                [name]: {
                  type: "Node",
                  properties: { name, provider: "AWS", cluster: "cluster-east", category: "Compute" },
                  labels: { displayName: name },
                  totalCost: 25,
                  cpuCost: 15,
                  ramCost: 10,
                  end: "2026-12-11T00:00:00Z",
                },
              },
            },
          });
        },
      },
    });
    for (const [val, headingPart] of [
      ["category", "Category"],
      ["provider", "Provider"],
      ["cluster", "Cluster"],
      ["assetType", "Asset Type"],
    ] as const) {
      await page.clock.fastForward(35_000);
      await groupSelect.selectOption(val);
      await expect(page.getByText(`Infrastructure Assets by ${headingPart}`)).toBeVisible();
      await expect(page.getByText(`report-asset-${val}`).first()).toBeVisible();
    }
  });
});
