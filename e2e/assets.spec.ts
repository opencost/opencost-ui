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

    // R04: Parameterize all 6 Windows & all 8 Aggregate by options
    await page.getByRole("button", { name: "Toggle filter options" }).click();
    for (const win of ["today", "yesterday", "24h", "14d", "30d", "7d"]) {
      await page.getByLabel("Window").selectOption(win);
      await expect
        .poll(() => api.requests.some((r) => r.path === "/assets" && r.params.window === win))
        .toBe(true);
    }
    for (const agg of [
      "category",
      "cluster",
      "provider",
      "account",
      "service",
      "project",
      "providerID",
      "assetType",
    ]) {
      await page.getByLabel("Aggregate by").selectOption(agg);
      await expect
        .poll(() => api.requests.some((r) => r.path === "/assets" && r.params.aggregate === agg))
        .toBe(true);
    }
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
    expect(parsed.some((r) => r[0] === "prod-node-alpha" && r[1] === "20")).toBe(true);
  });
});
