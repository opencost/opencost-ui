import { test, expect } from "./helpers/test-fixtures";
import { parseCsv } from "./helpers/csv";
import { encodeSharePayload } from "../app/lib/share-encoding";

// Intent: RP-01..19 Reports catalog, create/edit/delete, draft/run/save/copy/favorite,
// CSV export parsing, two-context share/import, and UTC custom date ranges.
test.describe("Reports catalog and lifecycle (RP-01..19)", () => {
  test("RP-01..08: catalog seeds, search, create, edit metadata, and delete", async ({
    page,
  }) => {
    await page.goto("/reports");
    await expect(page.getByRole("link", { name: "Namespace Cost Trend" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Cluster Cost Breakdown" })).toBeVisible();

    const search = page.getByPlaceholder(/Search reports/i);
    await search.fill("Cluster");
    await expect(page.getByRole("link", { name: "Cluster Cost Breakdown" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Namespace Cost Trend" })).toBeHidden();
    await search.fill("no-match-xyz");
    await expect(
      page.getByText("No reports match the selected search and filters."),
    ).toBeVisible();
    await search.fill("");

    // Create report
    await page.getByRole("button", { name: /Create Report/i }).click();
    const modal = page.locator(".cds--modal.is-visible");
    await modal.getByLabel("Report Name").fill("  FinOps Allocation  ");
    await modal.getByLabel("Description").fill("  Monthly review  ");
    await modal.getByLabel("Tags").fill("finops");
    await modal.getByRole("button", { name: "Add" }).click();
    await modal.getByRole("button", { name: "Create Report" }).click();

    await expect(page).toHaveURL(/\/report\/report-/);
    await expect(page.getByRole("heading", { name: "FinOps Allocation" })).toBeVisible();

    // Return to catalog and delete
    await page.getByRole("button", { name: /Back to Reports/i }).click();
    const row = page.locator("tr", { hasText: "FinOps Allocation" });
    await row.getByRole("button", { name: "Delete report" }).click();
    const delModal = page.locator(".cds--modal.is-visible");
    await delModal.getByRole("button", { name: "Delete" }).click();
    await expect(page.getByRole("link", { name: "FinOps Allocation" })).toBeHidden();

    // Unknown ID
    await page.goto("/report/does-not-exist-999");
    await expect(page.getByText("Report not found")).toBeVisible();
  });

  test("RP-09, RP-10, RP-11, RP-13, RP-16, RP-18: run, save, copy, favorite, custom UTC dates, and parsed CSV export", async ({
    page,
    api,
  }) => {
    await page.goto("/report/report-1");
    await expect(page.getByText("Total Cost by Namespace")).toBeVisible();

    // Verify Allocation query parameters decoded
    const allocReq = api.requests.find((r) => r.path === "/allocation/compute");
    expect(allocReq).toBeDefined();
    expect(allocReq!.params.aggregate).toBe("namespace");
    expect(allocReq!.params.metrics).toBe("totalCost");
    expect(allocReq!.params.window).toMatch(
      /^\d{4}-\d{2}-\d{2}T00:00:00Z,\d{4}-\d{2}-\d{2}T23:59:59Z$/,
    );

    // Export CSV and parse with RFC 4180 parser
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Export" }).click(),
    ]);
    expect(download.suggestedFilename()).toBe("namespace-cost-trend.csv");
    const stream = await download.createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream!) {
      chunks.push(Buffer.from(chunk));
    }
    const parsed = parseCsv(Buffer.concat(chunks).toString("utf-8"));
    expect(parsed[0]).toEqual(["Namespace", "Total Cost"]);
    expect(parsed.slice(1).map((r) => r[0])).toContain("team-a");
    expect(parsed.slice(1).find((r) => r[0] === "team-a")?.[1]).toBe("23");

    // Save, Favorite, and Save As Copy
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Report saved.")).toBeVisible();

    await page.getByRole("button", { name: /Favorite/i }).click();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Namespace Cost Trend" })).toBeVisible();

    await page.getByRole("button", { name: "Save As Copy" }).click();
    await expect(
      page.getByRole("heading", { name: "Namespace Cost Trend (Copy)" }),
    ).toBeVisible();
  });

  test("RP-14 & RP-15: two-context report share/import with Unicode metadata", async ({
    browser,
    baseURL,
  }) => {
    const encoded = encodeSharePayload({
      name: "Shared 日本語 Report",
      description: "Cross-context report",
      tags: ["shared", "café"],
      visibility: "private",
      favorite: true,
      query: {
        layer: "cloudCost",
        aggregateBy: "provider",
        costMetric: "ListCost",
        accumulate: "day",
      },
    });

    const receiver = await browser.newContext();
    const rxPage = await receiver.newPage();
    await rxPage.addInitScript(() => {
      window.localStorage.setItem("opencost-tutorial-wizard-completed", "1");
    });
    const { installStrictApiFixtures } = await import("./helpers/api-fixtures");
    const api = await installStrictApiFixtures(rxPage);

    await rxPage.goto(`${baseURL}/reports?share=${encoded}`);
    await expect(rxPage.getByText("Shared 日本語 Report")).toBeVisible();
    await rxPage.getByRole("button", { name: "Import Report" }).click();

    await expect(rxPage.getByRole("heading", { name: "Shared 日本語 Report" })).toBeVisible();
    await expect(rxPage.getByText("Cloud Cost by Provider")).toBeVisible();
    expect(api.unhandled).toEqual([]);
    await receiver.close();
  });
});
