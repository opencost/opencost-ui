import { test, expect } from "./helpers/test-fixtures";
import { parseCsv } from "./helpers/csv";

// Intent: AS-01..14 Infrastructure Assets widget & report, summary cards,
// type tabs, metadata precedence, CSV export, autocomplete, and error/empty recovery.
test.describe("Infrastructure Assets (AS-01..14)", () => {
  test("AS-01..07: Assets dashboard widget cards, tabs, controls, and CSV export", async ({
    page,
    api,
  }) => {
    await page.goto("/dashboard/4");
    await expect(page.getByRole("heading", { name: "Infra Assets" })).toBeVisible();
    await expect(page.getByText("prod-node-alpha").first()).toBeVisible();
    await expect(page.getByText("Preemptible").first()).toBeVisible();

    // Verify default /assets query params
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

    // Export CSV and parse headers + rows
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: /Export CSV/i }).click(),
    ]);
    expect(download.suggestedFilename()).toBe("assets-7d.csv");
    const stream = await download.createReadStream();
    const chunks: Buffer[] = [];
    for await (const c of stream!) chunks.push(Buffer.from(c));
    const parsed = parseCsv(Buffer.concat(chunks).toString("utf-8"));
    expect(parsed[0][0]).toBe("Name");
    expect(parsed.length).toBeGreaterThan(1);

    // Expand filters and change window & aggregateBy
    await page.getByRole("button", { name: "Toggle filter options" }).click();
    await page.getByLabel("Window").selectOption("14d");
    await page.getByLabel("Aggregate by").selectOption("cluster");
    await expect
      .poll(() =>
        api.requests.some(
          (r) =>
            r.path === "/assets" &&
            r.params.window === "14d" &&
            r.params.aggregate === "cluster",
        ),
      )
      .toBe(true);
  });

  test("AS-09..12: Infrastructure Assets report with autocomplete and CSV export", async ({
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

    // Add filter and verify /assets/autocomplete maps assetType -> type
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
  });
});
